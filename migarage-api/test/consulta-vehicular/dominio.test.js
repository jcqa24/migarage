// Dominio y casos de uso de la consulta vehicular con consultores falsos (sin HTTP ni otros contextos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SolicitudConsulta } from '../../src/contextos/consulta-vehicular/dominio/SolicitudConsulta.js';
import { consultado, requiereCaptcha, noDisponible, estadoGeneral, tenenciaDesdeMultas } from '../../src/contextos/consulta-vehicular/dominio/informe.js';
import { crearCasosConsultaVehicular } from '../../src/contextos/consulta-vehicular/aplicacion/casos-de-uso.js';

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

function casosFalsos({ fallaCirculacion } = {}) {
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

test('consultarPlaca: un error inesperado se registra y no se expone', async () => {
  const { casos, errores } = casosFalsos({ fallaCirculacion: true });
  const r = await casos.consultarPlaca({ placa: 'ABC1234', holograma: '1', usuario: 'u' });
  assert.deepEqual(r.servicios.circulacion.error, { codigo: 'ERROR_INTERNO', mensaje: 'No se pudo consultar circulación.' });
  assert.equal(errores.length, 1);
  assert.equal(r.estadoGeneral, 'parcial');
});
