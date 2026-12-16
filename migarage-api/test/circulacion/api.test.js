import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';

const SECRETO = 'secreto-de-prueba';
const token = jwt.sign({ sub: 'u1' }, SECRETO, { expiresIn: '5m' });
let server, base, repo, horaActual, lectura;

before(() => {
  repo = crearRepositorioCirculacionMemoria({ vehiculos: [{ placa: 'MAB1235', holograma: '1' }] });
  horaActual = { fecha: '2026-11-30', hora: '09:00' }; // lunes
  const app = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({
        repositorio: repo,
        reloj: () => horaActual,
        fuenteContingencia: { url: 'x', leer: async () => lectura },
      }),
      multas: moduloMultasDePrueba(),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const AUTH = { Authorization: `Bearer ${token}` };
const post = (p, body, h = AUTH) =>
  fetch(base + '/v1/circulacion' + p, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const consulta = (body, h) => post('/consultas', body, h);
const diasNo = (body) => post('/dias-no-circula', body);
const admin = (method, p, body) =>
  fetch(base + '/v1/circulacion/admin' + p, { method, headers: { 'X-Admin-Key': 'admin', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

test('requiere bearer token válido', async () => {
  assert.equal((await consulta({ placa: 'MAB1235' }, {})).status, 401);
  assert.equal((await consulta({ placa: 'MAB1235' }, { Authorization: 'Bearer basura' })).status, 401);
});

test('admin requiere X-Admin-Key', async () => {
  assert.equal((await fetch(base + '/v1/circulacion/admin/contingencias')).status, 401);
  // el Bearer de la app no abre la administración
  assert.equal((await fetch(base + '/v1/circulacion/admin/contingencias', { headers: AUTH })).status, 401);
});

test('placa registrada, lunes 09:00: no circula', async () => {
  const j = await (await consulta({ placa: 'mab-1235' })).json();
  assert.equal(j.placa, 'MAB1235');
  assert.equal(j.fuente_holograma, 'registro');
  assert.equal(j.circula, false);
  assert.equal(j.motivos[0].tipo, 'hoy_no_circula');
});

test('fuera de horario sí circula', async () => {
  horaActual = { fecha: '2026-11-30', hora: '22:30' };
  const j = await (await consulta({ placa: 'MAB1235' })).json();
  assert.equal(j.circula, true);
  assert.equal(j.restriccion_en_el_dia, true);
  horaActual = { fecha: '2026-11-30', hora: '09:00' };
});

test('placa no registrada: la app manda el holograma en el body', async () => {
  const r = await consulta({ placa: 'XYZ1237' });
  assert.equal((await r.json()).error.codigo, 'HOLOGRAMA_REQUERIDO');
  assert.equal(r.status, 422);
  const j = await (await consulta({ placa: 'XYZ1237', holograma: '1' })).json();
  assert.equal(j.fuente_holograma, 'app');
  assert.equal(j.circula, true);
  assert.equal((await consulta({ placa: 'XYZ1237', holograma: '3' })).status, 400);
});

test('fecha opcional sin hora evalúa el día completo', async () => {
  const j = await (await consulta({ placa: 'MAB1235', fecha: '2026-12-07' })).json(); // lunes
  assert.equal(j.circula, false);
  assert.equal(j.hora, null);
});

test('dias-no-circula lista lunes y sábados impares', async () => {
  const j = await (await diasNo({ placa: 'MAB1235', desde: '2026-11-30', dias: 14 })).json();
  assert.deepEqual(j.dias_no_circula.map((d) => d.fecha), ['2026-11-30', '2026-12-05', '2026-12-07']);
  assert.equal(j.regla.dia_entre_semana, 'lunes');
  assert.equal((await diasNo({ placa: 'MAB1235', dias: 500 })).status, 400);
});

test('contingencia manual y suspensión desde admin', async () => {
  let r = await admin('POST', '/contingencias', { fecha: '2026-12-01', fase: 1 });
  assert.equal(r.status, 400); // falta paridad
  r = await admin('POST', '/contingencias', { fecha: '2026-12-01', fase: 1, paridad: 'impar' });
  assert.equal(r.status, 201);
  let j = await (await consulta({ placa: 'MAB1235', fecha: '2026-12-01' })).json();
  assert.equal(j.circula, false);
  assert.equal(j.contingencia.fase, '1');

  await admin('POST', '/suspensiones', { fecha: '2026-12-07', motivo: 'Prueba' });
  j = await (await diasNo({ placa: 'MAB1235', desde: '2026-11-30', dias: 14 })).json();
  assert.deepEqual(j.dias_no_circula.map((d) => d.fecha), ['2026-11-30', '2026-12-01', '2026-12-05']);

  assert.equal((await admin('DELETE', '/contingencias/2026-12-01')).status, 204);
  assert.equal((await admin('DELETE', '/suspensiones/2026-12-07')).status, 204);
});

test('registro de vehículos', async () => {
  assert.equal((await admin('PUT', '/vehiculos/AAA1112', { holograma: '2' })).status, 200);
  const j = await (await consulta({ placa: 'AAA1112', fecha: '2026-12-05' })).json(); // sábado
  assert.equal(j.circula, false);
  assert.equal((await admin('DELETE', '/vehiculos/AAA1112')).status, 204);
});

test('reglas: GET y PUT desde admin, con efecto inmediato', async () => {
  const reglas = await (await admin('GET', '/reglas')).json();
  assert.equal(reglas.horario.fin, '22:00');

  assert.equal((await admin('PUT', '/reglas', { ...reglas, horario: { inicio: '05:00' } })).status, 400);

  const nuevas = structuredClone(reglas);
  nuevas.horario.fin = '23:00';
  nuevas.terminaciones[5].dia = 2; // la 5 pasa a martes
  assert.equal((await admin('PUT', '/reglas', nuevas)).status, 200);

  let j = await (await consulta({ placa: 'MAB1235', fecha: '2026-12-01' })).json(); // martes
  assert.equal(j.circula, false);
  assert.equal(j.horario_restriccion.fin, '23:00');
  j = await (await consulta({ placa: 'MAB1235', fecha: '2026-11-30' })).json(); // lunes
  assert.equal(j.circula, true);

  assert.equal((await admin('PUT', '/reglas', reglas)).status, 200); // restaurar
});

test('la sincronización automática no pisa una contingencia manual', async () => {
  const sincronizar = async (fecha, hora, l) => {
    horaActual = { fecha, hora };
    lectura = l;
    const r = await admin('POST', '/contingencias/sincronizar');
    assert.equal(r.status, 200);
    return r.json();
  };
  const activa = { estado: 'activa', fase: '2', paridad: 'par' };
  await repo.guardarContingencia({ fecha: '2026-12-02', fase: '1', restricciones: [{ hologramas: ['2'] }], fuente: 'manual' });
  assert.equal((await sincronizar('2026-12-01', '15:00', activa)).fecha, '2026-12-02');
  const [c] = await repo.contingenciasEntre('2026-12-02', '2026-12-02');
  assert.equal(c.fuente, 'manual');

  await sincronizar('2026-12-02', '15:00', activa);
  const [c2] = await repo.contingenciasEntre('2026-12-03', '2026-12-03');
  assert.equal(c2.fuente, 'automatica');
  assert.equal(c2.fase, '2');

  await sincronizar('2026-12-02', '18:00', { estado: 'suspendida' });
  assert.equal((await repo.contingenciasEntre('2026-12-03', '2026-12-03')).length, 0);
  assert.equal((await repo.contingenciasEntre('2026-12-02', '2026-12-02')).length, 1); // manual intacta
  horaActual = { fecha: '2026-11-30', hora: '09:00' };
});

test('placa fuera de la regla de 5 a 8 caracteres y errores de administración', async () => {
  const r1 = await consulta({ placa: 'AB12', holograma: '1' });
  assert.equal(r1.status, 400);
  assert.equal((await r1.json()).error.codigo, 'PLACA_INVALIDA');
  assert.equal((await consulta({ placa: 'ABC123456', holograma: '1' })).status, 400);

  const r2 = await admin('GET', '/vehiculos/NOEX123');
  assert.equal(r2.status, 404);
  assert.equal((await r2.json()).error.codigo, 'VEHICULO_NO_ENCONTRADO');
  assert.equal((await (await admin('DELETE', '/contingencias/2030-01-01')).json()).error.codigo, 'CONTINGENCIA_NO_ENCONTRADA');
  assert.equal((await (await admin('DELETE', '/suspensiones/2030-01-01')).json()).error.codigo, 'SUSPENSION_NO_ENCONTRADA');
  const r3 = await admin('PUT', '/reglas', { horario: {} });
  assert.equal(r3.status, 400);
  assert.equal((await r3.json()).error.codigo, 'REGLAS_INVALIDAS');
  assert.equal((await (await admin('POST', '/contingencias', { fecha: '2026-12-01', fase: 3 })).json()).error.codigo, 'FASE_INVALIDA');
});

test('las rutas anteriores /v1/circula y /v1/admin ya no existen', async () => {
  const r = await fetch(base + '/v1/circula/consultas', { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json' }, body: '{"placa":"MAB1235"}' });
  assert.equal(r.status, 404);
  assert.equal((await fetch(base + '/v1/admin/reglas', { headers: { 'X-Admin-Key': 'admin' } })).status, 404);
});

test('discapacidad en el body exenta', async () => {
  // lunes 09:00, terminación 5
  assert.equal((await (await consulta({ placa: 'XYZ1235', holograma: '2' })).json()).circula, false);
  assert.equal((await (await consulta({ placa: 'XYZ1235', holograma: '2', discapacidad: true })).json()).circula, true);
});

test('salud y ruta inexistente', async () => {
  const s = await (await fetch(base + '/salud')).json();
  assert.equal(s.ok, true);
  const r = await fetch(base + '/v1/nada', { headers: AUTH });
  assert.equal(r.status, 404);
  assert.equal((await r.json()).error.codigo, 'RUTA_NO_ENCONTRADA');
  assert.ok(r.headers.get('x-request-id'));
});
