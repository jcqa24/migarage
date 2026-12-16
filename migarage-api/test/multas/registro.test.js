// Multas de Morelos: importación del CSV oficial por la ruta de administración y consulta por placa.
// Los registros son ficticios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearRegistroMultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';
import { crearFuenteRegistro } from '../../src/contextos/multas/infraestructura/externos/FuenteRegistro.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';

const SECRETO = 'secreto-de-prueba';
const AUTH = { Authorization: `Bearer ${jwt.sign({ sub: 'u1' }, SECRETO, { expiresIn: '5m' })}` };
const ADMIN = { 'X-Admin-Key': 'admin' };
let server, base, registro;

before(() => {
  registro = crearRegistroMultasMemoria();
  const portalFalso = { tipo: 'interactiva', nombre: 'Portal falso', iniciar: async () => ({ sesion: {}, captcha: { mime: 'image/png', base64: 'AAAA' } }), consultar: async () => ({ multas: [] }) };
  server = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba({
        registro,
        fuentes: { CMX: portalFalso, MOR: crearFuenteRegistro({ registro, entidad: 'MOR', nombre: 'Sistema estatal de infracciones de Morelos' }) },
      }),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
    paginaPrueba: false,
  }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const importar = (csv, estado = 'MOR', headers = ADMIN) =>
  fetch(`${base}/v1/multas/admin/importaciones?estado=${estado}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'text/csv' }, body: csv });
const consultar = (body) =>
  fetch(`${base}/v1/multas/consultas`, { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const ENCABEZADO = 'external_id,folio,plate,description,amount_mxn,occurred_at,status,issuing_authority_type,issuing_authority_name,municipality';

test('GET /v1/multas/estados lista CDMX (portal) y Morelos (registro)', async () => {
  const j = await (await fetch(`${base}/v1/multas/estados`, { headers: AUTH })).json();
  assert.deepEqual(j.datos.map((e) => [e.clave, e.tipo]), [['CMX', 'interactiva'], ['MOR', 'registro']]);
});

test('antes de importar: Morelos responde sin CAPTCHA, pero no afirma "sin multas"', async () => {
  const r = await consultar({ placa: 'MOR1234', estado: 'morelos' });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.estatus, 'completada');
  assert.equal(j.estado, 'MOR');
  assert.equal(j.total_multas, 0);
  assert.equal(j.cobertura, 'no_disponible');
  assert.match(j.mensaje_cobertura, /No se puede confirmar la ausencia de multas/);
});

test('la importación requiere X-Admin-Key (el Bearer de la app no sirve)', async () => {
  assert.equal((await importar(`${ENCABEZADO}\n`, 'MOR', {})).status, 401);
  assert.equal((await importar(`${ENCABEZADO}\n`, 'MOR', AUTH)).status, 401);
});

test('importación con filas inválidas: parcial, reporta cada fila y la cobertura queda parcial', async () => {
  const csv = [
    ENCABEZADO,
    'MOR-1,F-1,mor-1234,Exceso de velocidad,850.00,2026-03-01 09:15:00,pending,municipal,Tránsito Cuernavaca,Cuernavaca',
    'MOR-2,F-2,AB1,Placa corta,100,,pending,state,,',
    'MOR-3,F-3,MOR1234,Sin cinturón,abc,,pending,state,,',
  ].join('\n');
  const r = await importar(csv);
  assert.equal(r.status, 201);
  const j = await r.json();
  assert.equal(j.estado, 'MOR');
  assert.equal(j.estatus, 'parcial');
  assert.equal(j.estado_fuente, 'parcial');
  assert.deepEqual([j.leidas, j.insertadas, j.rechazadas], [3, 1, 2]);
  assert.deepEqual(j.errores.map((e) => [e.fila, e.codigo]), [[2, 'PLACA_INVALIDA'], [3, 'FILA_INVALIDA']]);

  const c = await (await consultar({ placa: 'MOR1234', estado: 'MOR' })).json();
  assert.equal(c.cobertura, 'parcial');
  assert.equal(c.total_multas, 1);
  assert.equal(c.multas[0].folio, 'F-1');
  assert.equal(c.multas[0].autoridad_tipo, 'municipal');
  assert.match(c.mensaje_cobertura, /puede haber más multas/);
});

test('importación sin errores: la cobertura pasa a completa y "sin multas" es confiable', async () => {
  const csv = `\uFEFF${ENCABEZADO}\nMOR-1,F-1,MOR1234,Exceso de velocidad,850.00,2026-03-01 09:15:00,paid,municipal,Tránsito Cuernavaca,Cuernavaca\n`;
  const j = await (await importar(csv)).json();
  assert.equal(j.estatus, 'exito');
  assert.equal(j.estado_fuente, 'disponible');

  const c = await (await consultar({ placa: 'MOR1234', estado: 'MOR' })).json();
  assert.equal(c.cobertura, 'completa');
  assert.equal(c.mensaje_cobertura, null);
  assert.equal(c.total_multas, 1); // MOR-1 se actualizó, no se duplicó
  assert.equal(c.multas[0].estatus, 'paid');
  assert.equal(c.monto_total, 850);
  assert.ok(c.ultima_sincronizacion);

  const limpia = await (await consultar({ placa: 'OTRA123', estado: 'MOR' })).json();
  assert.equal(limpia.total_multas, 0);
  assert.equal(limpia.cobertura, 'completa');
});

test('una importación que no guarda nada no degrada la fuente', async () => {
  const j = await (await importar(`${ENCABEZADO}\nX,,AB1,Placa corta,,,,,,\n`)).json();
  assert.equal(j.estatus, 'fallida');
  assert.equal(j.estado_fuente, null);
  assert.equal((await (await consultar({ placa: 'MOR1234', estado: 'MOR' })).json()).cobertura, 'completa');
});

test('errores de importación: CSV vacío o ilegible, estado sin registro o no soportado', async () => {
  const vacio = await importar('');
  assert.equal(vacio.status, 400);
  assert.equal((await vacio.json()).error.codigo, 'CSV_REQUERIDO');
  const ilegible = await importar('a,b\n"sin cerrar,1\n');
  assert.equal((await ilegible.json()).error.codigo, 'CSV_INVALIDO');
  const cdmx = await importar(`${ENCABEZADO}\n`, 'CMX');
  assert.equal(cdmx.status, 400);
  assert.equal((await cdmx.json()).error.codigo, 'IMPORTACION_NO_SOPORTADA');
  assert.equal((await (await importar(`${ENCABEZADO}\n`, 'JAL')).json()).error.codigo, 'ESTADO_NO_SOPORTADO');
});

test('GET /v1/multas/:placa con estado de registro consulta al momento', async () => {
  const r = await fetch(`${base}/v1/multas/MOR1234?estado=MOR`, { headers: AUTH });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).total_multas, 1);
});
