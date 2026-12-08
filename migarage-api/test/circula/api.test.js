import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { crearRepoMemoria } from '../../src/modulos/circula/repo-memoria.js';
import { crearRepoMultasMemoria } from '../../src/modulos/multas/repo-memoria.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/comun/auth.js';
import { sincronizarContingencia } from '../../src/modulos/circula/contingencias/monitor.js';

const SECRETO = 'secreto-de-prueba';
const token = jwt.sign({ sub: 'u1' }, SECRETO, { expiresIn: '5m' });
let server, base, repo, horaActual;

before(() => {
  repo = crearRepoMemoria({ vehiculos: [{ placa: 'MAB1235', holograma: '1' }] });
  horaActual = { fecha: '2026-11-30', hora: '09:00' }; // lunes
  const app = crearApp({
    circula: { repo, reloj: () => horaActual },
    multas: { repo: crearRepoMultasMemoria(), fuentes: {} },
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const AUTH = { Authorization: `Bearer ${token}` };
const post = (p, body, h = AUTH) =>
  fetch(base + '/v1/circula' + p, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const consulta = (body, h) => post('/consultas', body, h);
const diasNo = (body) => post('/dias-no-circula', body);
const admin = (method, p, body) =>
  fetch(base + '/v1/admin' + p, { method, headers: { 'X-Admin-Key': 'admin', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

test('requiere bearer token válido', async () => {
  assert.equal((await consulta({ placa: 'MAB1235' }, {})).status, 401);
  assert.equal((await consulta({ placa: 'MAB1235' }, { Authorization: 'Bearer basura' })).status, 401);
});

test('admin requiere X-Admin-Key', async () => {
  assert.equal((await fetch(base + '/v1/admin/contingencias')).status, 401);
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
  const fuente = { url: 'x', leer: async () => ({ estado: 'activa', fase: '2', paridad: 'par' }) };
  await repo.guardarContingencia({ fecha: '2026-12-02', fase: '1', restricciones: [{ hologramas: ['2'] }], fuente: 'manual' });
  await sincronizarContingencia({ fuente, repo, ahora: { fecha: '2026-12-01', hora: '15:00' }, log: {} });
  const [c] = await repo.contingenciasEntre('2026-12-02', '2026-12-02');
  assert.equal(c.fuente, 'manual');

  await sincronizarContingencia({ fuente, repo, ahora: { fecha: '2026-12-02', hora: '15:00' }, log: {} });
  const [c2] = await repo.contingenciasEntre('2026-12-03', '2026-12-03');
  assert.equal(c2.fuente, 'automatica');
  assert.equal(c2.fase, '2');

  const suspendida = { url: 'x', leer: async () => ({ estado: 'suspendida' }) };
  await sincronizarContingencia({ fuente: suspendida, repo, ahora: { fecha: '2026-12-02', hora: '18:00' }, log: {} });
  assert.equal((await repo.contingenciasEntre('2026-12-03', '2026-12-03')).length, 0);
  assert.equal((await repo.contingenciasEntre('2026-12-02', '2026-12-02')).length, 1); // manual intacta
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
