// Contrato HTTP de /v1/repuve, con un proveedor falso y persistencia en memoria.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloRepuve } from '../../src/contextos/repuve/infraestructura/modulo.js';
import { crearRepositorioRepuveMemoria } from '../../src/contextos/repuve/infraestructura/persistencia/RepositorioRepuveMemoria.js';
import { ErrorDominio } from '../../src/compartido/dominio/ErrorDominio.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';

const SECRETO = 'secreto-de-prueba';
const token = (sub) => ({ Authorization: `Bearer ${jwt.sign({ sub }, SECRETO, { expiresIn: '5m' })}` });
const AUTH = token('u1');

/** Respuestas del proveedor falso por valor consultado. */
const RESPUESTAS = {
  ABC1234: { estatus: 'completada', vehiculo: { marca: 'Nissan', modelo: 'Versa' }, alertas: [], mensaje: 'Sin reporte de robo', respuestaOriginal: { crudo: true } },
  ROB1234: { estatus: 'completada', vehiculo: { marca: 'VW' }, alertas: [{ tipo: 'robo', fecha: '2026-01-01' }], mensaje: null },
  NOE1234: { estatus: 'no_encontrado', vehiculo: null, alertas: [], mensaje: null },
  CVE1234: { estatus: 'completada', vehiculo: { marca: 'Kia' }, alertas: [{ tipo: 'robo' }], mensaje: null },
};
const llamadas = [];
const fuenteFalsa = {
  nombre: 'proveedor_prueba',
  async consultar(c) {
    llamadas.push(c.valor);
    if (c.valor === 'CAE1234') throw new ErrorDominio('REPUVE_NO_DISPONIBLE', 'El proveedor REPUVE respondió con estado 500.');
    if (c.valor === 'RAR1234') return { estatus: 'quien_sabe' };
    return RESPUESTAS[c.valor];
  },
};

let server, base, sinFuente, repositorio;
const arrancar = (repuve) => {
  const s = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba(),
      ...(repuve ? { repuve } : {}),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
    paginaPrueba: false,
  }).listen(0);
  return { s, url: `http://127.0.0.1:${s.address().port}` };
};

before(() => {
  repositorio = crearRepositorioRepuveMemoria();
  ({ s: server, url: base } = arrancar(crearModuloRepuve({ repositorio, fuente: fuenteFalsa, consultasPorMinuto: 8 })));
  sinFuente = arrancar(null);
});
after(() => { server.close(); sinFuente.s.close(); });

const post = (b, body, headers = AUTH) => fetch(`${b}/v1/repuve/consultas`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const get = (ruta, headers = AUTH) => fetch(base + ruta, { headers });

test('requiere bearer token', async () => {
  assert.equal((await post(base, { tipo_busqueda: 'placa', valor: 'ABC1234' }, {})).status, 401);
  assert.equal((await get('/v1/repuve/consultas/1', {})).status, 401);
});

test('POST /v1/repuve/consultas: vehículo encontrado, en español y sin la respuesta cruda', async () => {
  const r = await post(base, { tipo_busqueda: 'placa', valor: 'abc-1234' });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(typeof j.consulta_id, 'number');
  assert.equal(j.estatus, 'completada');
  assert.equal(j.tipo_busqueda, 'placa');
  assert.equal(j.valor, 'ABC1234');
  assert.equal(j.proveedor, 'proveedor_prueba');
  assert.deepEqual(j.vehiculo, { marca: 'Nissan', modelo: 'Versa' });
  assert.deepEqual(j.alertas, []);
  assert.equal(j.error, null);
  assert.ok(!('respuesta_original' in j) && !('respuestaOriginal' in j));
  assert.match(j.consultado_en, /^\d{4}-\d{2}-\d{2}T/);
  // se guardó para auditoría con el usuario y la respuesta cruda
  const fila = repositorio.filas.find((f) => f.id === j.consulta_id);
  assert.equal(fila.usuario, 'u:u1');
  assert.deepEqual(fila.respuestaOriginal, { crudo: true });
});

test('POST /v1/repuve/consultas: alertas de robo y no encontrado', async () => {
  const robo = await (await post(base, { tipo_busqueda: 'placa', valor: 'ROB1234' })).json();
  assert.deepEqual(robo.alertas, [{ tipo: 'robo', fecha: '2026-01-01' }]);
  const noe = await (await post(base, { tipo_busqueda: 'placa', valor: 'NOE1234' })).json();
  assert.equal(noe.estatus, 'no_encontrado');
  assert.equal(noe.vehiculo, null);
});

test('un fallo del proveedor se guarda como fallida y responde con consulta_id', async () => {
  const r = await post(base, { tipo_busqueda: 'placa', valor: 'CAE1234' });
  assert.equal(r.status, 502);
  const j = await r.json();
  assert.equal(j.error.codigo, 'REPUVE_NO_DISPONIBLE');
  assert.equal(typeof j.consulta_id, 'number');
  const guardada = await (await get(`/v1/repuve/consultas/${j.consulta_id}`)).json();
  assert.equal(guardada.estatus, 'fallida');
  assert.match(guardada.error, /500/);

  const rara = await post(base, { tipo_busqueda: 'placa', valor: 'RAR1234' });
  assert.equal(rara.status, 502);
  assert.equal((await rara.json()).error.codigo, 'RESPUESTA_NO_RECONOCIDA');
});

test('el mismo día otra petición del mismo vehículo reutiliza el resultado sin pagar otra consulta', async () => {
  const antes = llamadas.filter((v) => v === 'ABC1234').length;
  const j = await (await post(base, { tipo_busqueda: 'placa', valor: 'ABC-1234' }, token('otra-persona'))).json();
  assert.equal(j.desde_cache, true);
  assert.equal(j.estatus, 'completada');
  assert.equal(llamadas.filter((v) => v === 'ABC1234').length, antes);
});

test('un fallo no se reutiliza: la siguiente petición vuelve a intentar con el proveedor', async () => {
  const antes = llamadas.filter((v) => v === 'CAE1234').length;
  assert.equal((await post(base, { tipo_busqueda: 'placa', valor: 'CAE1234' })).status, 502);
  assert.equal(llamadas.filter((v) => v === 'CAE1234').length, antes + 1);
});

test('GET /v1/repuve/consultas/:id', async () => {
  const { consulta_id } = await (await post(base, { tipo_busqueda: 'placa', valor: 'ABC1234' })).json();
  const r = await get(`/v1/repuve/consultas/${consulta_id}`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).consulta_id, consulta_id);
  assert.equal((await get('/v1/repuve/consultas/999999')).status, 404);
  const malo = await get('/v1/repuve/consultas/abc');
  assert.equal(malo.status, 400);
  assert.equal((await malo.json()).error.codigo, 'ID_INVALIDO');
});

test('GET /v1/repuve/historial/:tipo/:valor: más reciente primero', async () => {
  const r = await get('/v1/repuve/historial/placa/abc-1234');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.tipo_busqueda, 'placa');
  assert.equal(j.valor, 'ABC1234');
  assert.equal(j.total, 1); // varias peticiones el mismo día, una sola consulta pagada
  assert.ok(j.datos.every((c) => c.valor === 'ABC1234'));
  const ids = j.datos.map((c) => c.consulta_id);
  assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  assert.equal((await get('/v1/repuve/historial/vin/ABC1234')).status, 400);
});

test('errores de validación con el formato único', async () => {
  const casos = [
    [{ valor: 'ABC1234' }, 'TIPO_BUSQUEDA_REQUERIDO'],
    [{ tipo_busqueda: 'vin', valor: 'ABC1234' }, 'TIPO_BUSQUEDA_INVALIDO'],
    [{ tipo_busqueda: 'placa' }, 'VALOR_REQUERIDO'],
    [{ tipo_busqueda: 'niv', valor: '123' }, 'NIV_INVALIDO'],
  ];
  for (const [body, codigo] of casos) {
    const r = await post(base, body, token('validacion'));
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((await r.json()).error.codigo, codigo);
  }
});

test('sin proveedor configurado responde SIN_FUENTE y no guarda nada', async () => {
  const r = await post(sinFuente.url, { tipo_busqueda: 'placa', valor: 'ABC1234' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.codigo, 'SIN_FUENTE');
  const salud = await (await fetch(`${sinFuente.url}/salud`)).json();
  assert.deepEqual(salud.repuve, { proveedor_configurado: false });
});

test('consulta vehicular incluye REPUVE y reutiliza un resultado reciente', async () => {
  const consultaPlaca = () => fetch(`${base}/v1/consulta-vehicular/placa`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...token('vehicular') },
    body: JSON.stringify({ placa: 'cve-1234', holograma: '1' }),
  }).then((r) => r.json());

  const primera = (await consultaPlaca()).servicios.repuve;
  assert.equal(primera.estado, 'consultado');
  assert.equal(primera.datos.estatus, 'completada');
  assert.deepEqual(primera.datos.alertas, [{ tipo: 'robo' }]);
  assert.equal(primera.datos.desde_cache, false);

  const segunda = (await consultaPlaca()).servicios.repuve;
  assert.equal(segunda.datos.desde_cache, true);
  assert.equal(segunda.datos.consulta_id, primera.datos.consulta_id);
  assert.equal(llamadas.filter((v) => v === 'CVE1234').length, 1); // solo se pagó una consulta
});

test('límite de consultas REPUVE por usuario', async () => {
  const h = token('limite');
  const estados = [];
  for (let i = 0; i < 9; i++) estados.push((await post(base, { tipo_busqueda: 'placa', valor: 'ABC1234' }, h)).status);
  assert.deepEqual(estados, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
});
