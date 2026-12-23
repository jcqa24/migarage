import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { crearContextos } from '../../src/composicion.js';
import { crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';
import { crearAviso } from '../../src/contextos/notificaciones/dominio/AvisoCirculacion.js';
import { crearModuloNotificaciones } from '../../src/contextos/notificaciones/infraestructura/modulo.js';
import { crearEnviadorFcm, enviadorDesdeEntorno } from '../../src/contextos/notificaciones/infraestructura/externos/EnviadorFcm.js';
import { iniciarAvisoDiario, minutosDe } from '../../src/contextos/notificaciones/infraestructura/programador-diario.js';
import { crearRepositorioEnviosMemoria, crearRepositorioTelefonosMemoria } from '../../src/contextos/notificaciones/infraestructura/persistencia/RepositoriosNotificacionesMemoria.js';

const auto = (placa, circula, extra = {}) => ({ placa, circula, horario: { inicio: '05:00', fin: '22:00' }, contingencia: null, suspension: null, ...extra });
const MIERCOLES = new Date('2026-12-23T12:00:00Z'); // 6:00 en CDMX: ABC1234 (terminación 4) no circula

test('texto del aviso', () => {
  const f = '2026-12-23';
  assert.deepEqual(crearAviso([auto('AAA1', false)], f), { titulo: '🚫 Hoy no circula tu auto', cuerpo: 'Miércoles 23 de diciembre: AAA1 no circula de 05:00 a 22:00.' });
  assert.deepEqual(crearAviso([auto('AAA1', true)], f), { titulo: '✅ Hoy sí circula tu auto', cuerpo: 'Miércoles 23 de diciembre: AAA1 puede circular todo el día.' });
  assert.deepEqual(crearAviso([auto('AAA1', false), auto('BBB2', true)], f), {
    titulo: '🚫 Hoy no circula AAA1', cuerpo: 'Miércoles 23 de diciembre: AAA1 no circula de 05:00 a 22:00. BBB2 sí circula.',
  });
  assert.match(crearAviso([auto('AAA1', false), auto('BBB2', false)], f).titulo, /no circulan AAA1 y BBB2/);
  assert.match(crearAviso([auto('AAA1', false, { contingencia: '1' })], f).cuerpo, /contingencia ambiental fase 1/);
  assert.match(crearAviso([auto('AAA1', true, { suspension: 'Navidad' })], f).cuerpo, /suspendido: Navidad/);
});

/** Contextos reales en memoria con un enviador falso. */
async function armar({ enviar = async () => 'enviado', tokens = { 7: ['t1', 't2'], 8: ['t3'] } } = {}) {
  const { flota, circulacion, ...resto } = crearContextos({ pool: null });
  await flota.casos.registrar({ cliente_id: '7', placa: 'ABC1234', tipo_vehiculo: 'auto', holograma: '1' });
  await flota.casos.registrar({ cliente_id: '7', placa: 'ABC1235', tipo_vehiculo: 'auto', holograma: '1' });
  await flota.casos.registrar({ cliente_id: '8', placa: 'MOT12', tipo_vehiculo: 'moto' }); // sin avisos: no es auto
  await flota.casos.registrar({ cliente_id: '9', placa: 'ABC1234', tipo_vehiculo: 'auto', holograma: '1' }); // sin teléfono
  const enviados = [];
  const enviador = { async preparar() {}, async enviar(t, aviso) { enviados.push([t, aviso]); return enviar(t); } };
  const notificaciones = crearModuloNotificaciones({
    flota, circulacion, telefonos: crearRepositorioTelefonosMemoria(tokens), envios: crearRepositorioEnviosMemoria(), enviador, ahora: () => MIERCOLES,
  });
  return { contextos: { ...resto, flota, circulacion, notificaciones }, casos: notificaciones.casos, enviados };
}

test('un aviso por cliente a todos sus teléfonos, una sola vez al día', async () => {
  const { casos, enviados } = await armar();
  const previa = await casos.vistaPrevia();
  assert.deepEqual(previa.avisos.map((a) => [a.clienteId, a.telefonos]), [['7', 2], ['9', 0]]);
  assert.equal(enviados.length, 0);
  assert.deepEqual(await casos.enviarCirculacion(), { fecha: '2026-12-23', clientes: 2, enviados: 1, yaEnviados: 0, sinTelefono: 1, fallidos: 0 });
  assert.deepEqual(enviados.map(([t]) => t), ['t1', 't2']);
  assert.match(enviados[0][1].cuerpo, /ABC1234 no circula de 05:00 a 22:00\. ABC1235 sí circula/);
  assert.equal((await casos.enviarCirculacion()).yaEnviados, 1);
  assert.equal(enviados.length, 2);
});

test('si no le llegó a ningún teléfono se puede reintentar; si uno falla, basta con el otro', async (t) => {
  t.mock.method(console, 'error', () => {});
  let falla = true;
  const { casos } = await armar({ enviar: async (tk) => { if (falla || tk === 't1') throw new Error('sin red'); return 'enviado'; } });
  assert.equal((await casos.enviarCirculacion()).fallidos, 1);
  falla = false;
  assert.equal((await casos.enviarCirculacion()).enviados, 1);
});

test('rutas de administración', async () => {
  const { contextos, enviados } = await armar();
  const server = crearApp({ contextos, authBearer: (_q, _s, n) => n(), authAdmin: crearAuthAdmin(['admin']), paginaPrueba: false }).listen(0);
  const pedir = async (method, body, clave = 'admin', q = '') => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/notificaciones/admin/circulacion${q}`, {
      method, headers: { 'X-Admin-Key': clave, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return [r.status, await r.json()];
  };
  try {
    assert.equal((await pedir('GET', undefined, 'mala'))[0], 401);
    const [, previa] = await pedir('GET', undefined, 'admin', '?cliente_id=7');
    assert.deepEqual([previa.total, previa.datos[0].cliente_id, previa.datos[0].telefonos], [1, '7', 2]);
    assert.equal((await pedir('POST', {}))[0], 400); // no se avisa a todos por error
    assert.equal(enviados.length, 0);
    assert.equal((await pedir('POST', { cliente_id: 7 }))[1].enviados, 1);
    assert.equal((await pedir('POST', { todos: true }))[1].ya_enviados, 1);
  } finally { server.close(); }
});

test('apagado por defecto; activo exige la cuenta de servicio', async () => {
  assert.equal(enviadorDesdeEntorno({}), null);
  assert.equal(enviadorDesdeEntorno({ FIREBASE_CREDENTIALS: 'x' }), null);
  assert.throws(() => enviadorDesdeEntorno({ PUSH_NOTIFICACIONES_ACTIVAS: 'true' }), /FIREBASE_CREDENTIALS/);
  assert.throws(() => enviadorDesdeEntorno({ PUSH_NOTIFICACIONES_ACTIVAS: 'true', FIREBASE_CREDENTIALS: 'no-existe.json' }), /No se pudo leer/);
});

test('FCM: mensaje, renovación del acceso y errores', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const cuenta = { project_id: 'p1', client_email: 'x@p1', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  const pedidos = [];
  const respuestas = [[401, {}], [200, {}], [404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }], [400, { error: { status: 'INVALID_ARGUMENT' } }]];
  let accesos = 0;
  const pedir = async (url, o) => {
    if (url.includes('oauth2')) {
      const c = jwt.verify(o.body.get('assertion'), publicKey, { algorithms: ['RS256'], audience: url, issuer: 'x@p1' });
      assert.match(c.scope, /firebase\.messaging/);
      return Response.json({ access_token: `a${++accesos}`, expires_in: 3600 });
    }
    pedidos.push([url, o.headers.Authorization, JSON.parse(o.body).message]);
    const [status, cuerpo] = respuestas.shift();
    return Response.json(cuerpo, { status });
  };
  const fcm = crearEnviadorFcm({ cuenta, pedir });
  await fcm.preparar();
  assert.equal(await fcm.enviar('t', { titulo: 'T', cuerpo: 'C' }, { tipo: 'x' }), 'enviado');
  assert.deepEqual(pedidos.map((p) => p[1]), ['Bearer a1', 'Bearer a2']);
  assert.equal(pedidos[0][0], 'https://fcm.googleapis.com/v1/projects/p1/messages:send');
  assert.deepEqual([pedidos[1][2].token, pedidos[1][2].notification, pedidos[1][2].data], ['t', { title: 'T', body: 'C' }, { tipo: 'x' }]);
  assert.equal(await fcm.enviar('t', { titulo: 'T', cuerpo: 'C' }, {}), 'telefono_inexistente');
  await assert.rejects(fcm.enviar('t', { titulo: 'T', cuerpo: 'C' }, {}), /400 INVALID_ARGUMENT/);
});

test('programador: a la hora configurada, y al arrancar solo si el aviso todavía es útil', async (t) => {
  assert.equal(minutosDe('06:30'), 390);
  assert.throws(() => minutosDe('6am'), /HH:MM/);
  const bitacora = { info() {}, error() {} };
  const correr = async (iso, activas = true) => {
    let n = 0;
    const p = iniciarAvisoDiario({ casos: { activas: () => activas, enviarCirculacion: async () => { n++; } }, hora: '06:00', ahora: () => new Date(iso), bitacora });
    await new Promise(setImmediate);
    p.detener();
    return n;
  };
  assert.equal(await correr('2026-12-23T11:59:00Z'), 0); // 5:59
  assert.equal(await correr('2026-12-23T14:00:00Z'), 1); // 8:00, se reinició
  assert.equal(await correr('2026-12-23T21:00:00Z'), 0); // 15:00, ya no
  assert.equal(await correr('2026-12-23T14:00:00Z', false), 0); // apagado
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date('2026-12-23T11:59:00Z') });
  let n = 0;
  const p = iniciarAvisoDiario({ casos: { activas: () => true, enviarCirculacion: async () => { n++; } }, hora: '06:00', bitacora });
  t.mock.timers.tick(60_000);
  assert.equal(n, 1);
  p.detener();
});
