// Comportamiento de /v1/consulta-vehicular: una placa, todos los servicios en el mismo proceso.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearMockPortal } from '../multas/mock-portal.js';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearFuenteCdmx } from '../../src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js';
import { crearFuenteRegistro } from '../../src/contextos/multas/infraestructura/externos/FuenteRegistro.js';
import { crearRegistroMultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';

const RUTAS = {
  estados: '/v1/consulta-vehicular/estados',
  placa: '/v1/consulta-vehicular/placa',
  captcha: (id) => `/v1/consulta-vehicular/multas/${id}/captcha`,
};

const SECRETO = 'secreto-de-prueba';
const token = (sub = 'u1') => jwt.sign({ sub }, SECRETO, { expiresIn: '5m' });

function levantar({ fuentes, registro = crearRegistroMultasMemoria(), consultasPorMinuto = 50 }) {
  const server = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba({ fuentes, registro, consultasPorMinuto }),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
    peticionesPorMinuto: 1000,
    paginaPrueba: false,
  }).listen(0);
  return { base: `http://127.0.0.1:${server.address().port}`, registro, cerrar: () => server.close() };
}

let portal, conPortal, sinFuentes;

before(async () => {
  portal = crearMockPortal({
    multasPorPlaca: {
      ABC1234: [['03123456', '12/09/2026', 'Estacionarse en lugar prohibido', 'Art. 30 Fr. I RTCDMX', '20 UMA', '$2,262.80', 'NO PAGADA']],
    },
  }).listen(0);
  const registro = crearRegistroMultasMemoria();
  conPortal = levantar({
    registro,
    fuentes: {
      CMX: crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${portal.address().port}` }),
      MOR: crearFuenteRegistro({ registro, entidad: 'MOR', nombre: 'Registro de Morelos' }),
    },
  });
  sinFuentes = levantar({ fuentes: {} });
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
const VEHICULO = { placa: 'abc-1234', holograma: '1', estado_registro: 'CMX', tipo_vehiculo: 'particular' };

test('consulta vehicular: requiere bearer token; la ruta anterior ya no existe', async () => {
  assert.equal((await pedir(conPortal, RUTAS.placa, { body: VEHICULO, auth: false })).status, 401);
  assert.equal((await pedir(conPortal, '/v1/consulta-general/placa', { body: VEHICULO })).status, 404);
});

test('consulta vehicular: estados con verificación y con multas', async () => {
  const r = await pedir(conPortal, RUTAS.estados);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.verificacion.datos.map((e) => e.clave), ['CMX']);
  assert.deepEqual(j.multas.datos.map((e) => [e.clave, e.tipo]), [['CMX', 'interactiva'], ['MOR', 'registro']]);
});

test('consulta vehicular: valida la entrada', async () => {
  const casos = [
    [{ holograma: '1' }, 400, 'PLACA_REQUERIDA'],
    [{ placa: 'A1', holograma: '1' }, 400, 'PLACA_INVALIDA'],
    [{ placa: 'ABCDEFG', holograma: '1' }, 400, 'PLACA_INVALIDA'],
    [{ placa: 'ABC1234' }, 422, 'HOLOGRAMA_REQUERIDO'],
    [{ placa: 'ABC1234', holograma: '3' }, 400, 'HOLOGRAMA_INVALIDO'],
    [{ placa: 'ABC1234', holograma: '1', estado_registro: 'XX' }, 400, 'ESTADO_INVALIDO'],
    [{ placa: 'ABC1234', holograma: '1', estado_multas: 'JAL' }, 400, 'ESTADO_NO_SOPORTADO'],
    [{ placa: 'ABC1234', holograma: '1', tipo_vehiculo: 'moto' }, 400, 'TIPO_VEHICULO_INVALIDO'],
    [{ placa: 'ABC1234', holograma: '1', discapacidad: 'si' }, 400, 'DISCAPACIDAD_INVALIDA'],
  ];
  for (const [body, status, codigo] of casos) {
    const r = await pedir(conPortal, RUTAS.placa, { body });
    assert.equal(r.status, status, JSON.stringify(body));
    assert.equal((await r.json()).error.codigo, codigo, JSON.stringify(body));
  }
});

test('consulta vehicular: agrega los servicios; multas CDMX pide CAPTCHA y se continúa aquí', async () => {
  const r = await pedir(conPortal, RUTAS.placa, { body: VEHICULO });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.placa, 'ABC1234');
  assert.ok(!Number.isNaN(Date.parse(j.consultado_en)));
  assert.deepEqual(Object.keys(j.servicios).sort(), ['circulacion', 'dias_no_circula', 'multas', 'repuve', 'tenencia', 'verificacion']);

  const { circulacion, dias_no_circula: dias, multas, verificacion, tenencia, repuve } = j.servicios;
  // Sin proveedor REPUVE la sección es informativa y no cuenta para el estado general
  assert.deepEqual(repuve, { estado: 'no_disponible', error: { codigo: 'SIN_FUENTE', mensaje: 'La consulta REPUVE no está configurada.' } });
  assert.equal(circulacion.estado, 'consultado');
  assert.equal(circulacion.datos.placa, 'ABC1234');
  assert.equal(typeof circulacion.datos.circula, 'boolean');
  assert.equal(dias.estado, 'consultado');
  // Holograma 1 con terminación 4 no circula un día entre semana: en 30 días hay al menos 4
  assert.ok(dias.datos.dias_no_circula.length >= 4);
  assert.equal(verificacion.estado, 'consultado');
  // Catálogo oficial 2026: terminación 4 verifica en marzo-abril y septiembre-octubre
  assert.equal(verificacion.datos.verificacion.estatus, 'programada');
  assert.match(verificacion.datos.verificacion.fuente, /Gaceta Oficial/);
  assert.equal(verificacion.datos.tipo_vehiculo, 'particular');
  assert.equal(tenencia.estado, 'sin_fuente');
  assert.equal(multas.estado, 'requiere_captcha');
  assert.match(multas.datos.consulta_id, /^[0-9a-f-]{36}$/i);
  assert.equal(j.estado_general, 'parcial'); // multas aún no termina

  const id = multas.datos.consulta_id;
  assert.equal((await pedir(conPortal, RUTAS.captcha(id), { body: { captcha: 'K7P2Q' }, sub: 'otro' })).status, 404);

  // CAPTCHA incorrecto: 422 con el informe completo y un CAPTCHA nuevo en multas
  const mal = await pedir(conPortal, RUTAS.captcha(id), { body: { captcha: 'XXXXX' } });
  assert.equal(mal.status, 422);
  const jmal = await mal.json();
  assert.equal(jmal.error.codigo, 'CAPTCHA_INCORRECTO');
  assert.equal(jmal.servicios.multas.estado, 'requiere_captcha');
  assert.equal(jmal.servicios.multas.datos.consulta_id, id);
  assert.equal(jmal.servicios.circulacion.estado, 'consultado');

  // CAPTCHA correcto: el informe completo con las multas resueltas; el resto es lo del paso 1
  const ok = await pedir(conPortal, RUTAS.captcha(id), { body: { captcha: 'K7P2Q' } });
  assert.equal(ok.status, 200);
  const jm = await ok.json();
  assert.equal(jm.placa, 'ABC1234');
  assert.deepEqual(Object.keys(jm.servicios).sort(), ['circulacion', 'dias_no_circula', 'multas', 'repuve', 'tenencia', 'verificacion']);
  assert.equal(jm.servicios.multas.estado, 'consultado');
  assert.equal(jm.servicios.multas.datos.estado, 'CMX');
  assert.equal(jm.servicios.multas.datos.total_multas, 1);
  assert.equal(jm.servicios.multas.datos.multas[0].folio, '03123456');
  assert.deepEqual(jm.servicios.circulacion, circulacion);
  assert.deepEqual(jm.servicios.verificacion, verificacion);
  assert.deepEqual(jm.servicios.repuve, repuve);
  assert.equal(jm.servicios.tenencia.estado, 'incluida_en_multas');
  assert.equal(jm.estado_general, 'completo');

  // Ya resuelta, el informe no se puede volver a pedir con ese id
  assert.equal((await pedir(conPortal, RUTAS.captcha(id), { body: { captcha: 'K7P2Q' } })).status, 404);
});

test('consulta vehicular: valida el paso del CAPTCHA', async () => {
  const r1 = await pedir(conPortal, RUTAS.captcha('no-es-uuid'), { body: { captcha: 'K7P2Q' } });
  assert.equal(r1.status, 400);
  assert.equal((await r1.json()).error.codigo, 'CONSULTA_ID_INVALIDO');
  const r2 = await pedir(conPortal, RUTAS.captcha('00000000-0000-0000-0000-000000000000'), { body: { captcha: ' ' } });
  assert.equal(r2.status, 400);
  assert.equal((await r2.json()).error.codigo, 'CAPTCHA_REQUERIDO');
  const r3 = await pedir(conPortal, RUTAS.captcha('00000000-0000-0000-0000-000000000000'), { body: { captcha: 'K7P2Q' } });
  assert.equal(r3.status, 404);
});

test('consulta vehicular: auto con placas de Morelos (multas MOR sin CAPTCHA; verificación no disponible)', async () => {
  const id = await conPortal.registro.iniciarImportacion('MOR');
  await conPortal.registro.guardarMulta('MOR', {
    idExterno: 'MOR-1', placa: 'MOR1234', folio: 'F-1', motivo: 'Exceso de velocidad', montoNumero: 850, fecha: '2026-03-01 09:15:00',
    estatus: 'pending', autoridadTipo: 'municipal', autoridad: 'Tránsito Cuernavaca', municipio: 'Cuernavaca',
  });
  await conPortal.registro.terminarImportacion(id, { estatus: 'exito', leidas: 1, insertadas: 1, rechazadas: 0, errores: [] });
  await conPortal.registro.actualizarEstadoFuente('MOR', 'disponible', new Date());

  const r = await pedir(conPortal, RUTAS.placa, { body: { placa: 'MOR1234', holograma: '0', estado_registro: 'morelos' } });
  assert.equal(r.status, 200);
  const { servicios: s, estado_general } = await r.json();
  assert.equal(s.circulacion.estado, 'consultado'); // Hoy No Circula aplica a cualquier auto en CDMX
  assert.equal(s.multas.estado, 'consultado');
  assert.equal(s.multas.datos.estado, 'MOR');
  assert.equal(s.multas.datos.cobertura, 'completa');
  assert.equal(s.multas.datos.total_multas, 1);
  assert.equal(s.verificacion.estado, 'no_disponible');
  assert.equal(s.verificacion.error.codigo, 'ESTADO_NO_SOPORTADO');
  assert.equal(estado_general, 'parcial');
});

test('consulta vehicular: placas CDMX con multas de Morelos elegidas a mano', async () => {
  const r = await pedir(conPortal, RUTAS.placa, { body: { ...VEHICULO, placa: 'XYZ9876', estado_multas: 'MOR' } });
  const { servicios: s, estado_general } = await r.json();
  assert.equal(s.multas.estado, 'consultado');
  assert.equal(s.multas.datos.total_multas, 0);
  assert.equal(s.multas.datos.cobertura, 'completa');
  assert.equal(s.verificacion.estado, 'consultado');
  assert.equal(estado_general, 'completo');
});

test('consulta vehicular: multas con cobertura no confirmada no cuentan como completas', async () => {
  const registro = crearRegistroMultasMemoria();
  const srv = levantar({ registro, fuentes: { MOR: crearFuenteRegistro({ registro, entidad: 'MOR', nombre: 'Registro de Morelos' }) } });
  try {
    const j = await (await pedir(srv, RUTAS.placa, { body: { ...VEHICULO, estado_multas: 'MOR' } })).json();
    assert.equal(j.servicios.multas.estado, 'consultado');
    assert.equal(j.servicios.multas.datos.cobertura, 'no_disponible');
    assert.equal(j.estado_general, 'parcial');
  } finally { srv.cerrar(); }
});

test('consulta vehicular: si un servicio falla, devuelve resultado parcial con el error en su sección', async () => {
  const r = await pedir(sinFuentes, RUTAS.placa, { body: VEHICULO });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.estado_general, 'parcial');
  assert.equal(j.servicios.multas.estado, 'no_disponible');
  assert.equal(j.servicios.multas.error.codigo, 'ESTADO_NO_SOPORTADO');
  assert.equal(j.servicios.circulacion.estado, 'consultado');
  assert.equal(j.servicios.verificacion.estado, 'consultado');
});

test('consulta vehicular: comparte el límite de consultas de multas por usuario', async () => {
  const srv = levantar({ fuentes: {}, consultasPorMinuto: 1 });
  try {
    assert.equal((await pedir(srv, RUTAS.placa, { body: VEHICULO, sub: 'limitado' })).status, 200);
    const r = await pedir(srv, '/v1/multas/consultas', { body: { placa: 'ABC1234' }, sub: 'limitado' });
    assert.equal(r.status, 429);
  } finally { srv.cerrar(); }
});
