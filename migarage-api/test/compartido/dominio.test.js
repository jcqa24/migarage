import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Placa } from '../../src/compartido/dominio/Placa.js';
import { Holograma } from '../../src/compartido/dominio/Holograma.js';
import { EntidadFederativa } from '../../src/compartido/dominio/EntidadFederativa.js';
import { ErrorDominio } from '../../src/compartido/dominio/ErrorDominio.js';

/** @param {() => unknown} fn @param {string} codigo */
const fallaCon = (fn, codigo) => assert.throws(fn, (e) => e instanceof ErrorDominio && e.codigo === codigo);

test('Placa: normaliza mayúsculas, espacios y guiones', () => {
  const p = Placa.crear(' abc-12 34 ');
  assert.equal(p.valor, 'ABC1234');
  assert.equal(String(p), 'ABC1234');
  assert.equal(JSON.stringify({ p }), '{"p":"ABC1234"}');
});

test('Placa: de 5 a 8 caracteres alfanuméricos con al menos un dígito', () => {
  for (const ok of ['AB123', 'ABC1234', 'ABCD1234', '12345']) assert.equal(Placa.crear(ok).valor, ok);
  fallaCon(() => Placa.crear(undefined), 'PLACA_REQUERIDA');
  fallaCon(() => Placa.crear(' - '), 'PLACA_REQUERIDA');
  for (const mal of ['AB12', 'ABCDE12345', 'ABCDEFG', 'ABC.123', 'ÑAB123']) fallaCon(() => Placa.crear(mal), 'PLACA_INVALIDA');
});

test('Placa: terminación es el último dígito, aunque termine en letra', () => {
  assert.equal(Placa.crear('ABC1234').terminacion, '4');
  assert.equal(Placa.crear('123ABC').terminacion, '3');
});

test('Placa: es inmutable y se compara por valor', () => {
  const p = Placa.crear('ABC1234');
  assert.ok(p.equals(Placa.crear('abc-1234')));
  assert.ok(!p.equals(Placa.crear('ABC1235')));
  assert.throws(() => { /** @type {any} */ (p).otra = 1; }, TypeError);
});

test('Holograma: acepta los cinco valores y distingue requerido de inválido', () => {
  for (const v of ['00', '0', '1', '2', 'exento']) assert.equal(Holograma.crear(v).valor, v);
  assert.equal(Holograma.crear(' EXENTO ').valor, 'exento');
  assert.equal(Holograma.crear(1).valor, '1');
  assert.ok(Holograma.crear('exento').esExento);
  assert.ok(!Holograma.crear('00').esExento);
  fallaCon(() => Holograma.crear(''), 'HOLOGRAMA_REQUERIDO');
  fallaCon(() => Holograma.crear(null), 'HOLOGRAMA_REQUERIDO');
  fallaCon(() => Holograma.crear('3'), 'HOLOGRAMA_INVALIDO');
});

test('EntidadFederativa: claves ISO, alias y catálogo de 32', () => {
  assert.equal(EntidadFederativa.crear('cmx').clave, 'CMX');
  assert.equal(EntidadFederativa.crear('cdmx').nombre, 'Ciudad de México');
  assert.equal(EntidadFederativa.crear('EdoMex').clave, 'MEX');
  assert.equal(EntidadFederativa.crear('MOR').nombre, 'Morelos');
  assert.ok(EntidadFederativa.crear('cdmx').equals(EntidadFederativa.crear('CMX')));
  assert.deepEqual(JSON.parse(JSON.stringify(EntidadFederativa.crear('MOR'))), { clave: 'MOR', nombre: 'Morelos' });
  assert.equal(EntidadFederativa.todas().length, 32);
  assert.equal(EntidadFederativa.crear('oaxaca').clave, 'OAX');
  assert.equal(EntidadFederativa.crear('Estado de México').clave, 'MEX');
  assert.equal(EntidadFederativa.crear('nuevo leon').clave, 'NLE');
  assert.equal(EntidadFederativa.crear('Ciudad de México').clave, 'CMX');
  fallaCon(() => EntidadFederativa.crear(''), 'ESTADO_REQUERIDO');
  fallaCon(() => EntidadFederativa.crear('XYZ'), 'ESTADO_INVALIDO');
  fallaCon(() => EntidadFederativa.crear('toString'), 'ESTADO_INVALIDO');
});

test('VigenciaDiaria: un resultado vale hasta la medianoche de CDMX (UTC-6), no 24 horas', async () => {
  const { fechaCdmx, vigenteHoy } = await import('../../src/compartido/dominio/VigenciaDiaria.js');
  // 23:30 del 20 de diciembre en CDMX = 05:30 UTC del 21
  assert.equal(fechaCdmx('2026-12-21T05:30:00Z'), '2026-12-20');
  assert.equal(vigenteHoy('2026-12-20T15:00:00Z', new Date('2026-12-21T05:59:00Z')), true); // 09:00 y 23:59 del mismo día
  assert.equal(vigenteHoy('2026-12-21T05:59:00Z', new Date('2026-12-21T06:00:00Z')), false); // 23:59 -> 00:00: día nuevo
  assert.equal(vigenteHoy(null, new Date()), false);
  assert.equal(vigenteHoy('no es fecha', new Date()), false);
});
