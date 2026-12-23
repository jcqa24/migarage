// /v1/flota de punta a punta: registro, sincronización contra un portal simulado y lectura desde lo guardado.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloFlota } from '../../src/contextos/flota/infraestructura/modulo.js';
import { crearRepositorioFlotaMemoria } from '../../src/contextos/flota/infraestructura/persistencia/RepositorioFlotaMemoria.js';
import { crearModuloRepuve } from '../../src/contextos/repuve/infraestructura/modulo.js';
import { crearRepositorioRepuveMemoria } from '../../src/contextos/repuve/infraestructura/persistencia/RepositorioRepuveMemoria.js';
import { crearFuenteCdmx } from '../../src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js';
import { crearFuenteRegistro } from '../../src/contextos/multas/infraestructura/externos/FuenteRegistro.js';
import { crearRegistroMultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';
import { crearModuloVerificacion } from '../../src/contextos/verificacion/infraestructura/modulo.js';
import { crearMockPortal } from '../multas/mock-portal.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';

const SECRETO = 'secreto-de-prueba';
let portal, server, base, contextos, visitasPortal = 0, visitasRepuve = 0;

before(() => {
  portal = crearMockPortal({
    multasPorPlaca: { ABC1234: [['03123456', '12/09/2026', 'Estacionarse en lugar prohibido', 'Art. 30', '20 UMA', '$2,262.80', 'NO PAGADA']] },
  });
  portal.on('request', () => { visitasPortal++; });
  portal.listen(0);
  const circulacion = crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() });
  const registro = crearRegistroMultasMemoria();
  const multas = moduloMultasDePrueba({
    registro,
    fuentes: {
      CMX: crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${portal.address().port}` }),
      MOR: crearFuenteRegistro({ registro, entidad: 'MOR', nombre: 'Registro de Morelos' }),
    },
  });
  const repuve = crearModuloRepuve({
    repositorio: crearRepositorioRepuveMemoria(),
    fuente: { nombre: 'prueba', async consultar() { visitasRepuve++; return { estatus: 'completada', vehiculo: { marca: 'Nissan' }, alertas: [], mensaje: null }; } },
  });
  const flota = crearModuloFlota({ repositorio: crearRepositorioFlotaMemoria(), circulacion, multas, repuve, verificacion: crearModuloVerificacion({ anio: 2026 }) });
  contextos = componerContextos({ circulacion, multas, repuve, flota });
  server = crearApp({
    contextos, authBearer: crearAuthBearer({ secreto: SECRETO }), authAdmin: crearAuthAdmin(['admin']), peticionesPorMinuto: 1000, paginaPrueba: false,
  }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { portal.close(); server.close(); });

async function pedir(metodo, ruta, body, { sub = '7', admin = false, tipo_usuario = 'contribuyente' } = {}) {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(admin ? { 'X-Admin-Key': 'admin' } : { Authorization: `Bearer ${jwt.sign({ sub, tipo_usuario }, SECRETO, { expiresIn: '5m' })}` }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, json: r.status === 204 ? null : await r.json() };
}
const ADMIN = { admin: true };
const AUTO = { placa: 'abc-1234', tipo_vehiculo: 'auto', holograma: '1' };

test('ciclo completo: registrar, sincronizar, resolver el CAPTCHA como operador y leer sin tocar las fuentes', async () => {
  const alta = await pedir('POST', '/v1/flota/vehiculos', { ...AUTO, cliente_id: 'intruso' });
  assert.equal(alta.status, 201);
  assert.equal(alta.json.dia_no_circula, 'miércoles'); // terminación 4
  assert.ok(alta.json.no_circula.fechas.length >= 4);
  assert.equal(alta.json.multas.CMX.estado, 'pendiente');
  assert.equal(alta.json.sincronizado_en, null);
  assert.equal(visitasPortal + visitasRepuve, 0);
  // el dueño sale del token, no del cuerpo; la misma placa puede tenerla otro cliente
  assert.equal((await contextos.flota.casos.listar('intruso')).length, 0);
  assert.equal((await pedir('POST', '/v1/flota/admin/vehiculos', { ...AUTO, cliente_id: '8' }, ADMIN)).json.cliente_id, '8');
  assert.equal((await pedir('POST', '/v1/flota/vehiculos', { placa: 'MOT12', tipo_vehiculo: 'moto' })).json.dia_no_circula, null);

  assert.deepEqual(await contextos.flota.casos.sincronizarTodos(), { total: 3, completos: 0, conErrores: 3, fallidos: 0 });
  let v = (await pedir('GET', '/v1/flota/vehiculos/ABC1234')).json;
  assert.equal(v.errores_sincronizacion.CMX.codigo, 'REQUIERE_CAPTCHA');
  assert.equal(v.multas.CMX.estado, 'pendiente'); // nunca "al día" sin confirmarlo
  assert.equal(v.multas.MEX.estado, 'sin_fuente');
  assert.equal(v.multas.MEX.total, 0);
  assert.equal(v.multas.MOR.estado, 'no_disponible');
  assert.equal(v.repuve.estado, 'sin_reporte');
  assert.equal(visitasRepuve, 2); // una por placa, no por cliente

  assert.deepEqual((await pedir('GET', '/v1/flota/admin/captchas', undefined, ADMIN)).json.datos.sort(), ['ABC1234', 'MOT12']);
  const paso1 = await pedir('POST', '/v1/flota/admin/vehiculos/ABC1234/multas/CMX', {}, ADMIN);
  assert.equal(paso1.status, 202);
  assert.match(paso1.json.captcha.data_uri, /^data:image/);
  const ruta = `/v1/flota/admin/captchas/${paso1.json.consulta_id}`;
  assert.equal((await pedir('POST', ruta, { captcha: 'MAL' }, ADMIN)).status, 422);
  assert.equal((await pedir('POST', ruta, { captcha: 'K7P2Q' }, ADMIN)).status, 200);

  const visitas = visitasPortal + visitasRepuve;
  for (const sub of ['7', '8']) { // se guardó para los dos clientes que tienen la placa
    v = (await pedir('GET', '/v1/flota/vehiculos/abc-1234', undefined, { sub })).json;
    assert.equal(v.multas.CMX.estado, 'con_multas');
    assert.equal(v.multas.CMX.datos[0].folio, '03123456');
    assert.equal(v.tenencia.estado, 'sin_adeudos');
    assert.deepEqual(v.errores_sincronizacion, {});
  }

  // La consulta vehicular conserva su forma y ahora lee la base
  const informe = await pedir('POST', '/v1/consulta-vehicular/placa', { placa: 'ABC1234', holograma: '1' });
  const s = informe.json.servicios;
  assert.equal(s.multas.estado, 'consultado');
  assert.equal(s.multas.datos.total_multas, 1);
  assert.deepEqual(s.tenencia, { estado: 'incluida_en_multas', resultado: 'sin_adeudos' });
  assert.equal(s.repuve.datos.vehiculo.marca, 'Nissan');
  assert.equal(informe.json.estado_general, 'completo');
  const ajena = await pedir('POST', '/v1/consulta-vehicular/placa', { placa: 'ABC1234', holograma: '1' }, { sub: '9' });
  assert.equal(ajena.json.servicios.multas.error.codigo, 'VEHICULO_NO_ENCONTRADO');
  assert.equal(visitasPortal + visitasRepuve, visitas);
});

test('la app ya no puede disparar consultas en vivo', async () => {
  const antes = visitasPortal + visitasRepuve;
  for (const [ruta, body] of [
    ['/v1/multas/consultas', { placa: 'ZZZ9999' }], ['/v1/multas/consultas/x/captcha', { captcha: 'a' }],
    ['/v1/repuve/consultas', { tipo_busqueda: 'placa', valor: 'ZZZ9999' }],
  ]) {
    const r = await pedir('POST', ruta, body);
    assert.equal(r.status, 409, ruta);
    assert.equal(r.json.error.codigo, 'CONSULTA_EN_VIVO_DESHABILITADA');
  }
  assert.equal(visitasPortal + visitasRepuve, antes);
});

test('cada cliente solo ve y borra lo suyo; admin exige su clave', async () => {
  assert.equal((await pedir('GET', '/v1/flota/vehiculos', undefined, { sub: '9' })).json.total, 0);
  assert.equal((await pedir('DELETE', '/v1/flota/vehiculos/ABC1234', undefined, { sub: '9' })).status, 404);
  assert.equal((await pedir('GET', '/v1/flota/admin/captchas')).status, 401);
  assert.equal((await pedir('POST', '/v1/flota/admin/vehiculos/ZZZ9999/multas/CMX', {}, ADMIN)).status, 404);
  assert.equal((await pedir('DELETE', '/v1/flota/vehiculos/MOT12')).status, 204);
  assert.equal((await pedir('GET', '/v1/flota/vehiculos/MOT12')).status, 404);
});

test('el token de un empleado con el mismo id no abre los vehículos del contribuyente', async () => {
  for (const tipo_usuario of ['empleado', undefined]) {
    const token = jwt.sign({ sub: '7', ...(tipo_usuario ? { tipo_usuario } : {}) }, SECRETO);
    for (const [ruta, method, body] of [['/v1/flota/vehiculos', 'GET'], ['/v1/flota/vehiculos/ABC1234', 'GET'], ['/v1/consulta-vehicular/placa', 'POST', '{"placa":"ABC1234","holograma":"1"}']]) {
      const r = await fetch(base + ruta, { method, body, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
      assert.equal(r.status, 403, ruta);
    }
  }
});

test('incluye la verificación; sin calendario aplicable es desconocida, nunca exenta', async () => {
  const auto = (await pedir('GET', '/v1/flota/vehiculos/ABC1234')).json.verificacion;
  assert.equal(auto.estatus, 'programada');
  assert.equal(auto.anio, 2026);
  assert.match(auto.periodo.inicio, /^2026-(03|09)-01$/); // terminación 4
  assert.match(auto.fuente, /Gaceta Oficial/);
  const sub = 'verif';
  const moto = await pedir('POST', '/v1/flota/vehiculos', { placa: 'MOT34', tipo_vehiculo: 'moto' }, { sub });
  assert.equal(moto.json.verificacion.estatus, 'desconocido');
  await pedir('POST', '/v1/flota/vehiculos', { ...AUTO, placa: 'MOR1234', estado_registro: 'MOR' }, { sub });
  const lista = (await pedir('GET', '/v1/flota/vehiculos', undefined, { sub })).json.datos;
  assert.deepEqual(lista.map((v) => v.verificacion.estatus), ['desconocido', 'desconocido']);
  assert.match(lista[0].verificacion.mensaje, /Morelos/);
});

test('no verificado hasta que el cliente sube su boleta; solo él la ve', async () => {
  const ruta = '/v1/flota/vehiculos/ABC1234/verificacion/boleta';
  const enviar = (method, { sub = '7', body, placa = ruta } = {}) => fetch(base + placa, {
    method, body, headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${jwt.sign({ sub, tipo_usuario: 'contribuyente' }, SECRETO)}` },
  });
  const estado = async (sub) => (await pedir('GET', '/v1/flota/vehiculos/ABC1234', undefined, { sub })).json.verificacion;
  assert.equal((await estado('7')).estado, 'no_verificado');
  assert.equal((await estado('7')).boleta, null);
  assert.equal((await enviar('GET')).status, 404);
  assert.equal((await enviar('PUT', { body: 'no es una boleta' })).status, 400);
  assert.equal((await enviar('PUT')).status, 400);
  assert.equal((await enviar('PUT', { body: Buffer.alloc(5 * 1024 * 1024 + 1) })).status, 413);
  assert.equal((await estado('7')).estado, 'no_verificado');

  const pdf = Buffer.from('%PDF-1.7 boleta');
  const r = await enviar('PUT', { body: pdf });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).verificacion.estado, 'verificado');
  assert.equal((await estado('7')).boleta.mime, 'application/pdf');
  const bajada = await enviar('GET');
  assert.equal(bajada.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await bajada.arrayBuffer()), pdf);

  // el cliente 8 tiene la misma placa, pero no ha subido la suya
  assert.equal((await estado('8')).estado, 'no_verificado');
  assert.equal((await enviar('GET', { sub: '8' })).status, 404);
  const moto = await enviar('PUT', { sub: 'verif', body: pdf, placa: '/v1/flota/vehiculos/MOT34/verificacion/boleta' });
  assert.equal((await moto.json()).error.codigo, 'VERIFICACION_SOLO_AUTOS');
});

test('volver a registrar actualiza los datos y recalcula el día sin perder lo sincronizado', async () => {
  const r = await pedir('POST', '/v1/flota/vehiculos', { ...AUTO, holograma: '0' });
  assert.equal(r.json.dia_no_circula, null);
  assert.equal(r.json.multas.CMX.estado, 'con_multas');
  assert.equal(r.json.multas.CMX.datos.length, 1);
});
