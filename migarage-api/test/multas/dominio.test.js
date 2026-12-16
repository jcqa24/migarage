// Dominio de multas, sin HTTP ni base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EntidadFederativa } from '../../src/compartido/dominio/EntidadFederativa.js';
import { Placa } from '../../src/compartido/dominio/Placa.js';
import { Multa } from '../../src/contextos/multas/dominio/Multa.js';
import { coberturaDeFuente, mensajeCobertura } from '../../src/contextos/multas/dominio/cobertura.js';
import { crearResultado } from '../../src/contextos/multas/dominio/resultado.js';
import { ConsultaPendiente, REINTENTOS_CAPTCHA } from '../../src/contextos/multas/dominio/ConsultaPendiente.js';
import { normalizarFilaRegistro, resumirImportacion } from '../../src/contextos/multas/dominio/importacion.js';

test('Multa: forma pública común y validación de monto y autoridad', () => {
  const m = new Multa({ folio: 'F1', montoNumero: 10, montoTexto: '$10.00', adicionales: { fundamento: 'Art. 1', folio: 'ignorado' } });
  assert.deepEqual(m.toJSON(), {
    fundamento: 'Art. 1', folio: 'F1', fecha: null, motivo: null, monto: '$10.00', monto_numero: 10,
    estatus: null, autoridad: null, autoridad_tipo: 'desconocida', municipio: null,
  });
  assert.throws(() => new Multa({ montoNumero: -1 }), { codigo: 'MULTA_INVALIDA' });
  assert.throws(() => new Multa({ autoridadTipo: /** @type {any} */ ('state') }), { codigo: 'MULTA_INVALIDA' });
});

test('cobertura: solo una fuente disponible permite afirmar que no hay multas', () => {
  assert.equal(coberturaDeFuente('disponible'), 'completa');
  assert.equal(coberturaDeFuente('parcial'), 'parcial');
  for (const e of ['sin_configurar', 'error', null, undefined]) assert.equal(coberturaDeFuente(/** @type {any} */ (e)), 'no_disponible');
  assert.equal(mensajeCobertura('completa', 0), null);
  assert.match(mensajeCobertura('parcial', 0), /No se puede confirmar la ausencia/);
  assert.match(mensajeCobertura('no_disponible', 2), /puede haber más multas/);
});

test('crearResultado: totales calculados o los que publica la fuente', () => {
  const base = { entidad: EntidadFederativa.crear('MOR'), placa: Placa.crear('abc-1234'), fuente: 'Prueba', consultadoEn: new Date('2026-12-16T12:00:00Z') };
  const r = crearResultado({ ...base, cobertura: 'parcial', multas: [{ montoNumero: 100.105 }, { montoNumero: 50 }, {}] });
  assert.equal(r.estado, 'MOR');
  assert.equal(r.placa, 'ABC1234');
  assert.equal(r.consultado_en, '2026-12-16T12:00:00.000Z');
  assert.equal(r.total_multas, 3);
  assert.equal(r.monto_total, 150.11);
  assert.match(r.mensaje_cobertura, /puede haber más/);
  assert.ok(Object.isFrozen(r));

  const p = crearResultado({ ...base, cobertura: 'completa', multas: [], totalMultas: 2, montoTotal: 0, adicionales: { tenencia: 'sin_adeudos', estado: 'x' } });
  assert.equal(p.total_multas, 2);
  assert.equal(p.tenencia, 'sin_adeudos');
  assert.equal(p.estado, 'MOR'); // los adicionales no pisan los campos comunes
});

test('ConsultaPendiente: dueño y reintentos', () => {
  let c = new ConsultaPendiente({ id: '1', entidad: 'CMX', placa: 'ABC1234', dueno: 'u:1', sesion: { s: 1 } });
  assert.ok(c.perteneceA('u:1'));
  assert.ok(!c.perteneceA('u:2'));
  for (let i = 0; i < REINTENTOS_CAPTCHA; i++) {
    assert.ok(c.puedeReintentar());
    c = c.conNuevaSesion({ s: i + 2 });
  }
  assert.ok(!c.puedeReintentar());
  assert.equal(c.intentos, REINTENTOS_CAPTCHA);
  assert.deepEqual(c.sesion, { s: REINTENTOS_CAPTCHA + 1 });
});

test('normalizarFilaRegistro: formato de Morelos (inglés) y en español', () => {
  assert.deepEqual(normalizarFilaRegistro({
    external_id: 'DEMO-001', folio: 'FOL-1', plate: 'abc-123', description: 'Registro ficticio', amount_mxn: '250.00',
    occurred_at: '2026-01-15 10:30:00', status: 'Pending', issuing_authority_type: 'municipal', issuing_authority_name: 'Autoridad', municipality: 'Cuernavaca',
  }), {
    idExterno: 'DEMO-001', placa: 'ABC123', folio: 'FOL-1', motivo: 'Registro ficticio', montoNumero: 250, fecha: '2026-01-15 10:30:00',
    estatus: 'pending', autoridadTipo: 'municipal', autoridad: 'Autoridad', municipio: 'Cuernavaca',
  });
  const es = normalizarFilaRegistro({ placa: 'XYZ9876', motivo: 'Estacionarse', folio: 'A-9', monto: '$1,200.50', autoridad_tipo: 'state' });
  assert.equal(es.idExterno, 'folio:A-9');
  assert.equal(es.montoNumero, 1200.5);
  assert.equal(es.autoridadTipo, 'estatal');
  assert.equal(es.estatus, 'desconocido');
});

test('normalizarFilaRegistro: rechaza filas que no se pueden guardar con confianza', () => {
  const ok = { external_id: 'X', plate: 'ABC1234', description: 'Motivo' };
  assert.throws(() => normalizarFilaRegistro({ ...ok, plate: '' }), { codigo: 'PLACA_REQUERIDA' });
  assert.throws(() => normalizarFilaRegistro({ ...ok, plate: 'AB1' }), { codigo: 'PLACA_INVALIDA' });
  assert.throws(() => normalizarFilaRegistro({ ...ok, description: ' ' }), { codigo: 'FILA_INVALIDA' });
  assert.throws(() => normalizarFilaRegistro({ plate: 'ABC1234', description: 'Motivo' }), /external_id o folio/);
  assert.throws(() => normalizarFilaRegistro({ ...ok, amount_mxn: '-5' }), /Monto inválido/);
  assert.throws(() => normalizarFilaRegistro({ ...ok, amount_mxn: 'abc' }), /Monto inválido/);
  assert.throws(() => normalizarFilaRegistro({ ...ok, occurred_at: '15/01/2026' }), /Fecha inválida/);
  assert.throws(() => normalizarFilaRegistro({ ...ok, issuing_authority_type: 'otra' }), /Tipo de autoridad/);
});

test('resumirImportacion: sin rechazos, cobertura completa; sin filas guardadas, no cambia la fuente', () => {
  assert.deepEqual(resumirImportacion({ leidas: 3, insertadas: 3, rechazadas: 0 }), { estatus: 'exito', estadoFuente: 'disponible' });
  assert.deepEqual(resumirImportacion({ leidas: 3, insertadas: 2, rechazadas: 1 }), { estatus: 'parcial', estadoFuente: 'parcial' });
  assert.deepEqual(resumirImportacion({ leidas: 3, insertadas: 0, rechazadas: 3 }), { estatus: 'fallida', estadoFuente: null });
  assert.deepEqual(resumirImportacion({ leidas: 0, insertadas: 0, rechazadas: 0 }), { estatus: 'fallida', estadoFuente: null });
});
