// Reglas del vehículo del cliente y horario de la sincronización.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarLecturas, crearRegistro, situacionInicial } from '../../src/contextos/flota/dominio/VehiculoCliente.js';
import { crearBoleta, semestreDe } from '../../src/contextos/flota/dominio/Boleta.js';
import { iniciarSincronizadorDiario, siguienteEjecucion, ultimaEjecucion } from '../../src/contextos/flota/infraestructura/sincronizador-diario.js';

const AUTO = { cliente_id: 'c1', placa: 'abc-1234', tipo_vehiculo: 'auto', holograma: '1' };
const vehiculo = () => ({ id: 1, ...crearRegistro(AUTO), ...situacionInicial() });
const AHORA = new Date('2026-12-22T07:00:00Z');
const documento = (d) => ({ total_multas: 0, monto_total: 0, cobertura: 'completa', fuente: 'x', consultado_en: '2026-12-22T07:00:00.000Z', multas: [], ...d });
const falla = (codigo) => ({ ok: false, fallo: { codigo, mensaje: codigo } });

test('registro: normaliza, y solo el auto lleva holograma', () => {
  assert.deepEqual(crearRegistro(AUTO), { clienteId: 'c1', placa: 'ABC1234', tipoVehiculo: 'auto', estadoRegistro: 'CMX', holograma: '1', discapacidad: false });
  assert.equal(crearRegistro({ ...AUTO, tipo_vehiculo: 'moto' }).holograma, null);
  for (const [cambio, codigo] of [
    [{ cliente_id: '' }, 'CLIENTE_REQUERIDO'], [{ placa: 'A1' }, 'PLACA_INVALIDA'], [{ tipo_vehiculo: undefined }, 'TIPO_VEHICULO_REQUERIDO'],
    [{ tipo_vehiculo: 'camion' }, 'TIPO_VEHICULO_INVALIDO'], [{ holograma: undefined }, 'HOLOGRAMA_REQUERIDO'], [{ discapacidad: 'no' }, 'DISCAPACIDAD_INVALIDA'],
  ]) assert.throws(() => crearRegistro({ ...AUTO, ...cambio }), { codigo });
});

test('solo la cobertura completa permite afirmar que no hay multas', () => {
  const estado = (d) => aplicarLecturas(vehiculo(), { multas: { CMX: { ok: true, datos: documento(d) } } }, AHORA).multas.CMX.estado;
  assert.equal(estado({}), 'al_dia');
  assert.equal(estado({ cobertura: 'parcial' }), 'no_disponible');
  assert.equal(estado({ cobertura: 'parcial', total_multas: 2 }), 'con_multas');
});

test('un fallo conserva el último dato confirmado y queda anotado; al recuperarse se limpia', () => {
  const ok = aplicarLecturas(vehiculo(), {
    multas: { CMX: { ok: true, datos: documento({ total_multas: 1, multas: [{ folio: 'F1' }], tenencia: 'con_adeudos' }) } },
    repuve: { ok: true, datos: { estatus: 'completada', vehiculo: {}, alertas: [{ tipo: 'robo' }], mensaje: null, consultadoEn: 'x' } },
  }, AHORA);
  assert.equal(ok.repuve.estado, 'con_reporte');
  const mal = aplicarLecturas(ok, { multas: { CMX: falla('REQUIERE_CAPTCHA') }, repuve: falla('SIN_FUENTE') }, AHORA);
  assert.deepEqual(mal.multas.CMX, ok.multas.CMX);
  assert.deepEqual(mal.tenencia, ok.tenencia);
  assert.deepEqual(mal.repuve, ok.repuve);
  assert.deepEqual(Object.keys(mal.errores), ['CMX']);
  assert.deepEqual(aplicarLecturas(mal, { multas: { CMX: { ok: true, datos: documento({}) } } }, AHORA).errores, {});
});

test('sin dato previo distingue "todavía no" de "no hay fuente"', () => {
  const v = aplicarLecturas(vehiculo(), { multas: { CMX: falla('TIEMPO_AGOTADO'), MEX: falla('ESTADO_NO_SOPORTADO') }, repuve: falla('SIN_FUENTE') }, AHORA);
  assert.equal(v.multas.CMX.estado, 'pendiente');
  assert.equal(v.multas.CMX.total, null);
  assert.deepEqual([v.multas.MEX.estado, v.multas.MEX.total, v.multas.MEX.montoTotal], ['sin_fuente', 0, 0]); // 0, pero no 'al_dia'
  assert.equal(v.repuve.estado, 'sin_fuente');
  assert.deepEqual(Object.keys(v.errores), ['CMX']); // no tener fuente no es un fallo que atender
});

test('boleta: el tipo sale del contenido y el semestre, de la fecha en CDMX', () => {
  assert.equal(crearBoleta(Buffer.from('%PDF-1.7')).mime, 'application/pdf');
  assert.equal(crearBoleta(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)).mime, 'image/jpeg');
  assert.throws(() => crearBoleta(Buffer.from('<html>')), { codigo: 'BOLETA_INVALIDA' });
  assert.throws(() => crearBoleta(null), { codigo: 'BOLETA_REQUERIDA' });
  assert.equal(semestreDe(new Date('2026-07-01T05:59:00Z')), '2026-1'); // 30 de junio en CDMX
  assert.equal(semestreDe(new Date('2026-07-01T06:00:00Z')), '2026-2');
});

test('horario: la 1:00 de CDMX (07:00 UTC)', () => {
  const casos = [
    ['2026-12-22T06:59:59.999Z', '2026-12-21T07:00:00.000Z'],
    ['2026-12-22T07:00:00.000Z', '2026-12-22T07:00:00.000Z'],
    ['2026-12-23T03:00:00.500Z', '2026-12-22T07:00:00.000Z'],
    ['2026-07-15T12:00:00.000Z', '2026-07-15T07:00:00.000Z'], // sin horario de verano
  ];
  for (const [ahora, ultima] of casos) assert.equal(ultimaEjecucion(new Date(ahora)).toISOString(), ultima, ahora);
  assert.equal(siguienteEjecucion(new Date('2026-12-22T07:00:00Z')).toISOString(), '2026-12-23T07:00:00.000Z');
});

test('programador: corre al arrancar, cada día a la 1:00, y se detiene', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date('2026-12-22T18:00:00Z') });
  const cortes = [];
  const s = iniciarSincronizadorDiario({
    casos: { async sincronizarTodos({ antesDe }) { cortes.push(antesDe.toISOString()); } }, bitacora: { info() {}, error() {} },
  });
  assert.deepEqual(cortes, ['2026-12-22T07:00:00.000Z']);
  t.mock.timers.tick(13 * 3_600_000 - 1);
  assert.equal(cortes.length, 1);
  t.mock.timers.tick(1);
  t.mock.timers.tick(24 * 3_600_000);
  assert.deepEqual(cortes.slice(1), ['2026-12-23T07:00:00.000Z', '2026-12-24T07:00:00.000Z']);
  s.detener();
  t.mock.timers.tick(48 * 3_600_000);
  assert.equal(cortes.length, 3);
});
