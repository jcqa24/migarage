// Pruebas de comportamiento de verificación y consulta general (red de seguridad del refactor).
// Las rutas están centralizadas en RUTAS: al unificar el contrato en /v1 solo cambia este bloque.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { crearMockPortal } from '../multas/mock-portal.js';
import { crearApp } from '../../src/app.js';
import { crearFuenteCdmx } from '../../src/modulos/multas/fuentes/cdmx.js';
import { crearRepoMemoria } from '../../src/modulos/circula/repo-memoria.js';
import { crearRepoMultasMemoria } from '../../src/modulos/multas/repo-memoria.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/comun/auth.js';

const RUTAS = {
  estadosVerificacion: '/api/v1/states',
  calendario: (qs) => `/api/v1/verification/calendar?${new URLSearchParams(qs)}`,
  estadosGeneral: '/v1/consulta-general/estados',
  consultaPlaca: '/v1/consulta-general/placa',
  captchaGeneral: (id) => `/v1/consulta-general/multas/${id}/captcha`,
};

const SECRETO = 'secreto-de-prueba';
const token = (sub = 'u1') => jwt.sign({ sub }, SECRETO, { expiresIn: '5m' });

// La consulta general hoy se llama a sí misma por HTTP y lee la URL interna al crearse,
// así que se abre el puerto primero y luego se monta la app.
async function levantar({ fuentes }) {
  const server = http.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const previa = process.env.MIGARAGE_INTERNAL_URL;
  process.env.MIGARAGE_INTERNAL_URL = base;
  try {
    const app = crearApp({
      circula: { repo: crearRepoMemoria() },
      multas: { repo: crearRepoMultasMemoria(), fuentes, consultasPorMinuto: 50 },
      authBearer: crearAuthBearer({ secreto: SECRETO }),
      authAdmin: crearAuthAdmin(['admin']),
      peticionesPorMinuto: 1000,
      paginaPrueba: false,
    });
    server.on('request', app);
  } finally {
    if (previa === undefined) delete process.env.MIGARAGE_INTERNAL_URL;
    else process.env.MIGARAGE_INTERNAL_URL = previa;
  }
  return { base, cerrar: () => server.close() };
}

let portal, conPortal, sinFuentes;

before(async () => {
  portal = crearMockPortal({
    multasPorPlaca: {
      ABC1234: [['03123456', '12/09/2026', 'Estacionarse en lugar prohibido', 'Art. 30 Fr. I RTCDMX', '20 UMA', '$2,262.80', 'NO PAGADA']],
    },
  }).listen(0);
  const fuenteCdmx = crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${portal.address().port}` });
  conPortal = await levantar({ fuentes: { cdmx: fuenteCdmx } });
  sinFuentes = await levantar({ fuentes: {} });
});
after(() => {
  portal.close();
  conPortal.cerrar();
  sinFuentes.cerrar();
});

const pedir = (srv, ruta, { body, sub = 'u1', auth = true } = {}) => {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${token(sub)}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(srv.base + ruta, { method: body === undefined ? 'GET' : 'POST', headers, body: body && JSON.stringify(body) });
};
const VEHICULO = { placa: 'abc-1234', holograma: '1', estado_registro: 'CMX', tipo_vehiculo: 'private' };

// ---------- Verificación ----------

test('verificación: catálogo de estados solo con CMX', async () => {
  const r = await pedir(conPortal, RUTAS.estadosVerificacion, { auth: false });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { total: 1, data: [{ code: 'CMX', name: 'Ciudad de México' }] });
});

test('verificación: sin periodo 2027 cargado responde pending, nunca una fecha inventada', async () => {
  const r = await pedir(conPortal, RUTAS.calendario({ state: 'cmx', plate: 'abc-1234', vehicleType: 'private' }), { auth: false });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.plate, 'ABC1234');
  assert.equal(j.year, 2027);
  assert.equal(j.state.code, 'CMX');
  assert.equal(j.verification.status, 'pending');
  assert.equal(j.verification.plateEnding, '4');
  assert.equal(j.verification.period, null);
});

test('verificación: rechaza parámetros inválidos y estados desconocidos', async () => {
  const casos = [
    { state: 'CMX', plate: 'AB1', vehicleType: 'private' },        // placa corta
    { state: 'CMX', plate: 'ABCDEFG', vehicleType: 'private' },    // placa sin dígito
    { state: 'CMX', plate: 'ABC1234', vehicleType: 'moto' },       // tipo inválido
    { state: 'CDMX', plate: 'ABC1234', vehicleType: 'private' },   // clave de 4 letras
  ];
  for (const qs of casos) assert.equal((await pedir(conPortal, RUTAS.calendario(qs), { auth: false })).status, 400, JSON.stringify(qs));
  const r = await pedir(conPortal, RUTAS.calendario({ state: 'MOR', plate: 'ABC1234', vehicleType: 'private' }), { auth: false });
  assert.equal(r.status, 404);
});

// ---------- Consulta general ----------

test('consulta general: requiere bearer token', async () => {
  assert.equal((await pedir(conPortal, RUTAS.consultaPlaca, { body: VEHICULO, auth: false })).status, 401);
});

test('consulta general: estados del catálogo', async () => {
  const r = await pedir(conPortal, RUTAS.estadosGeneral);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).data.map((e) => e.code), ['CMX']);
});

test('consulta general: valida la entrada', async () => {
  const casos = [
    [{ holograma: '1' }, 400, 'PLACA_REQUERIDA'],
    [{ placa: 'A1', holograma: '1' }, 400, 'PLACA_INVALIDA'],
    [{ placa: 'ABCDEFG', holograma: '1' }, 400, 'PLACA_INVALIDA'],
    [{ placa: 'ABC1234' }, 422, 'HOLOGRAMA_REQUERIDO'],
    [{ placa: 'ABC1234', holograma: '3' }, 422, 'HOLOGRAMA_REQUERIDO'],
    [{ placa: 'ABC1234', holograma: '1', estado_registro: 'MOR' }, 400, 'ESTADO_NO_SOPORTADO'],
    [{ placa: 'ABC1234', holograma: '1', estado_multas: 'MOR' }, 400, 'ESTADO_NO_SOPORTADO'],
    [{ placa: 'ABC1234', holograma: '1', tipo_vehiculo: 'moto' }, 400, 'TIPO_VEHICULO_INVALIDO'],
  ];
  for (const [body, status, codigo] of casos) {
    const r = await pedir(conPortal, RUTAS.consultaPlaca, { body });
    assert.equal(r.status, status, JSON.stringify(body));
    assert.equal((await r.json()).error.codigo, codigo, JSON.stringify(body));
  }
});

test('consulta general: agrega los servicios; multas pide CAPTCHA y se continúa por la ruta general', async () => {
  const r = await pedir(conPortal, RUTAS.consultaPlaca, { body: VEHICULO });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.placa, 'ABC1234');
  assert.ok(!Number.isNaN(Date.parse(j.consultado_en)));
  assert.deepEqual(Object.keys(j.servicios).sort(), ['circulacion', 'dias_no_circula', 'multas', 'tenencia', 'verificacion']);

  const { circulacion, dias_no_circula: dias, multas, verificacion, tenencia } = j.servicios;
  assert.equal(circulacion.estado, 'consultado');
  assert.equal(circulacion.datos.placa, 'ABC1234');
  assert.equal(typeof circulacion.datos.circula, 'boolean');
  assert.equal(dias.estado, 'consultado');
  assert.ok(Array.isArray(dias.datos.dias_no_circula));
  // Holograma 1 con terminación 4 no circula un día entre semana: en 30 días hay al menos 4
  assert.ok(dias.datos.dias_no_circula.length >= 4);
  assert.equal(verificacion.estado, 'consultado');
  assert.equal(verificacion.datos.verification.status, 'pending');
  assert.equal(tenencia.estado, 'sin_fuente');
  assert.equal(multas.estado, 'requiere_captcha');
  assert.match(multas.datos.consulta_id, /^[0-9a-f-]{36}$/i);
  // Multas aún no está completa, por eso el resultado es parcial
  assert.equal(j.estado_general, 'parcial');

  const id = multas.datos.consulta_id;
  const ajeno = await pedir(conPortal, RUTAS.captchaGeneral(id), { body: { captcha: 'K7P2Q' }, sub: 'otro' });
  assert.equal(ajeno.status, 404);

  const mal = await pedir(conPortal, RUTAS.captchaGeneral(id), { body: { captcha: 'XXXXX' } });
  assert.equal(mal.status, 422);
  assert.equal((await mal.json()).error.codigo, 'CAPTCHA_INCORRECTO');

  const ok = await pedir(conPortal, RUTAS.captchaGeneral(id), { body: { captcha: 'K7P2Q' } });
  assert.equal(ok.status, 200);
  const jm = await ok.json();
  assert.equal(jm.total_multas, 1);
  assert.equal(jm.multas[0].folio, '03123456');
});

test('consulta general: valida el paso del CAPTCHA', async () => {
  const r1 = await pedir(conPortal, RUTAS.captchaGeneral('no-es-uuid'), { body: { captcha: 'K7P2Q' } });
  assert.equal(r1.status, 400);
  assert.equal((await r1.json()).error.codigo, 'CONSULTA_ID_INVALIDO');
  const r2 = await pedir(conPortal, RUTAS.captchaGeneral('00000000-0000-0000-0000-000000000000'), { body: { captcha: ' ' } });
  assert.equal(r2.status, 400);
  assert.equal((await r2.json()).error.codigo, 'CAPTCHA_REQUERIDO');
  const r3 = await pedir(conPortal, RUTAS.captchaGeneral('00000000-0000-0000-0000-000000000000'), { body: { captcha: 'K7P2Q' } });
  assert.equal(r3.status, 404);
});

test('consulta general: si un servicio falla, devuelve resultado parcial con el error en su sección', async () => {
  const r = await pedir(sinFuentes, RUTAS.consultaPlaca, { body: VEHICULO });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.estado_general, 'parcial');
  assert.equal(j.servicios.multas.estado, 'no_disponible');
  assert.equal(typeof j.servicios.multas.error.codigo, 'string');
  assert.equal(j.servicios.circulacion.estado, 'consultado');
  assert.equal(j.servicios.verificacion.estado, 'consultado');
});
