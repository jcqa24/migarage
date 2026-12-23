// Dominio y casos de uso de la consulta vehicular con consultores falsos (sin HTTP ni otros contextos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SolicitudConsulta } from '../../src/contextos/consulta-vehicular/dominio/SolicitudConsulta.js';
import { consultado, requiereCaptcha, noDisponible, estadoGeneral, tenenciaDesdeMultas } from '../../src/contextos/consulta-vehicular/dominio/informe.js';
import { crearCasosConsultaVehicular } from '../../src/contextos/consulta-vehicular/aplicacion/casos-de-uso.js';
import { ErrorDominio } from '../../src/compartido/dominio/ErrorDominio.js';

test('SolicitudConsulta: valores por defecto y normalización', () => {
  const s = SolicitudConsulta.crear({ placa: 'abc-1234', holograma: '1' });
  assert.equal(s.placa.valor, 'ABC1234');
  assert.equal(s.estadoRegistro.clave, 'CMX');
  assert.equal(s.estadoMultas.clave, 'CMX');
  assert.equal(s.estadoMultasExplicito, false);
  assert.equal(s.tipoVehiculo.valor, 'particular');
  assert.equal(s.discapacidad, false);
  assert.equal(s.municipio, null);

  const m = SolicitudConsulta.crear({ placa: 'MOR1234', holograma: 'exento', estado_registro: 'Morelos', estado_multas: 'cdmx', municipio: ' Cuernavaca ' });
  assert.equal(m.estadoRegistro.clave, 'MOR');
  assert.equal(m.estadoMultas.clave, 'CMX');
  assert.equal(m.estadoMultasExplicito, true);
  assert.equal(m.municipio, 'Cuernavaca');
  assert.ok(Object.isFrozen(m));
});

test('estadoGeneral: completo solo con todos los datos definitivos', () => {
  const ok = consultado({});
  assert.equal(estadoGeneral([ok, ok, ok, ok]), 'completo');
  assert.equal(estadoGeneral([ok, ok, consultado({}, { completo: false }), ok]), 'parcial');
  assert.equal(estadoGeneral([ok, requiereCaptcha({}), ok, ok]), 'parcial');
  const caido = noDisponible('X', 'x');
  assert.equal(estadoGeneral([caido, caido, requiereCaptcha({}), caido]), 'parcial'); // aún se puede resolver el CAPTCHA
  assert.equal(estadoGeneral([caido, caido, caido, caido]), 'no_disponible');
});

test('tenenciaDesdeMultas: solo si la consulta de multas la trae', () => {
  assert.deepEqual(tenenciaDesdeMultas(consultado({}), 'sin_adeudos'), { estado: 'incluida_en_multas', resultado: 'sin_adeudos' });
  assert.equal(tenenciaDesdeMultas(consultado({}), null).estado, 'sin_fuente');
  assert.equal(tenenciaDesdeMultas(requiereCaptcha({}), 'sin_adeudos').estado, 'sin_fuente');
});

function casosFalsos({ fallaCirculacion, repuve } = {}) {
  const errores = [];
  const casos = crearCasosConsultaVehicular({
    circulacion: {
      consultarHoy: async () => { if (fallaCirculacion) throw new TypeError('se cayó'); return consultado({ circula: true }); },
      diasNoCircula: async (_s, dias) => consultado({ dias }),
    },
    multas: {
      estados: () => [{ clave: 'CMX', nombre: 'Ciudad de México', fuente: 'x', tipo: 'interactiva' }],
      soporta: (e) => e.clave === 'CMX',
      iniciar: async () => ({ ...consultado({ total_multas: 0 }), tenencia: 'sin_adeudos' }),
      resolverCaptcha: async () => consultado({}),
    },
    verificacion: { estados: async () => [], consultar: async () => consultado({}) },
    repuve,
    ahora: () => new Date('2026-12-16T12:00:00Z'),
    bitacora: { error: (m, e) => errores.push([m, e]) },
  });
  return { casos, errores };
}

test('consultarPlaca: arma el informe y pide 30 días de calendario', async () => {
  const { casos } = casosFalsos();
  const r = await casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.equal(r.estadoGeneral, 'completo');
  assert.equal(r.consultadoEn.toISOString(), '2026-12-16T12:00:00.000Z');
  assert.deepEqual(r.servicios.diasNoCircula.datos, { dias: 30 });
  assert.equal(r.servicios.tenencia.resultado, 'sin_adeudos');
});

test('consultarPlaca: estado de multas sin fuente: error si se pidió, sección no disponible si se dedujo', async () => {
  const { casos } = casosFalsos();
  await assert.rejects(casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', estado_multas: 'MOR', usuario: 'u' }), { codigo: 'ESTADO_NO_SOPORTADO' });
  const r = await casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', estado_registro: 'MOR', usuario: 'u' });
  assert.equal(r.servicios.multas.estado, 'no_disponible');
  assert.equal(r.servicios.multas.error.codigo, 'ESTADO_NO_SOPORTADO');
});

test('consultarPlaca: REPUVE sin proveedor es informativo; con proveedor cuenta para el estado general', async () => {
  const sin = await casosFalsos().casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.equal(sin.servicios.repuve.error.codigo, 'SIN_FUENTE');
  assert.equal(sin.estadoGeneral, 'completo');

  const pedidas = [];
  const con = await casosFalsos({
    repuve: { disponible: () => true, consultar: async (d) => { pedidas.push(d); return consultado({ estatus: 'completada', alertas: [] }); } },
  }).casos.consultarPlaca({ placa: 'abc-1234', holograma: '1', usuario: 'u' });
  assert.deepEqual(pedidas, [{ placa: 'ABC1234', usuario: 'u' }]);
  assert.equal(con.servicios.repuve.estado, 'consultado');
  assert.equal(con.estadoGeneral, 'completo');

  const caido = await casosFalsos({
    repuve: { disponible: () => true, consultar: async () => { throw new ErrorDominio('REPUVE_NO_DISPONIBLE', 'falló'); } },
  }).casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.deepEqual(caido.servicios.repuve.error, { codigo: 'REPUVE_NO_DISPONIBLE', mensaje: 'falló' });
  assert.equal(caido.estadoGeneral, 'parcial');
});

test('resolverCaptchaMultas: devuelve el informe completo sin repetir REPUVE ni los demás servicios', async () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  const llamadas = { repuve: 0, circulacion: 0 };
  let intento = 0;
  const casos = crearCasosConsultaVehicular({
    circulacion: {
      consultarHoy: async () => { llamadas.circulacion++; return consultado({ circula: true }); },
      diasNoCircula: async () => consultado({ dias: 30 }),
    },
    multas: {
      estados: () => [{ clave: 'CMX', nombre: 'Ciudad de México', fuente: 'x', tipo: 'interactiva' }],
      soporta: () => true,
      iniciar: async () => requiereCaptcha({ consulta_id: ID }),
      resolverCaptcha: async () => (++intento === 1
        ? requiereCaptcha({ consulta_id: ID, error: { codigo: 'CAPTCHA_INCORRECTO', mensaje: 'x' } })
        : { ...consultado({ total_multas: 0 }), tenencia: 'sin_adeudos' }),
    },
    verificacion: { estados: async () => [], consultar: async () => consultado({}) },
    repuve: { disponible: () => true, consultar: async () => { llamadas.repuve++; return consultado({ estatus: 'completada', alertas: [] }); } },
  });

  const paso1 = await casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.equal(paso1.estadoGeneral, 'parcial');

  await assert.rejects(casos.resolverCaptchaMultas({ consultaId: ID, captcha: 'K', usuario: 'otro' }), { codigo: 'CONSULTA_NO_ENCONTRADA' });

  const mal = await casos.resolverCaptchaMultas({ consultaId: ID, captcha: 'X', usuario: 'u' });
  assert.equal(mal.servicios.multas.estado, 'requiere_captcha');
  assert.deepEqual(mal.servicios.repuve, paso1.servicios.repuve);

  const ok = await casos.resolverCaptchaMultas({ consultaId: ID, captcha: 'K', usuario: 'u' });
  assert.equal(ok.placa, 'ABC1234');
  assert.equal(ok.servicios.multas.estado, 'consultado');
  assert.equal(ok.servicios.repuve.estado, 'consultado');
  assert.equal(ok.servicios.tenencia.resultado, 'sin_adeudos');
  assert.equal(ok.estadoGeneral, 'completo');
  assert.deepEqual(llamadas, { repuve: 1, circulacion: 1 });

  await assert.rejects(casos.resolverCaptchaMultas({ consultaId: ID, captcha: 'K', usuario: 'u' }), { codigo: 'CONSULTA_NO_ENCONTRADA' });
});

test('consultarPlaca: un error inesperado se registra y no se expone', async () => {
  const { casos, errores } = casosFalsos({ fallaCirculacion: true });
  const r = await casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.deepEqual(r.servicios.circulacion.error, { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo consultar circulación.' });
  assert.equal(errores.length, 1);
  assert.equal(r.estadoGeneral, 'parcial');
});
