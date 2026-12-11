import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlate, getPlateEnding } from '../src/domain/plate.js';
import { findVerificationPeriod } from '../src/domain/lookup.js';
import { states } from '../src/data/states.js';

test('normaliza placa y obtiene su último dígito', () => {
  const plate = normalizePlate('abc-1234');
  assert.equal(plate, 'ABC1234');
  assert.equal(getPlateEnding(plate), '4');
});
test('si no hay calendario oficial devuelve pending y no exento', () => {
  const result = findVerificationPeriod({ state: 'CMX', plate: 'ABC1234', vehicleType: 'private' });
  assert.equal(result.status, 'pending');
  assert.equal(result.period, null);
  assert.match(result.message, /no significa que el vehículo esté exento/);
});
test('catálogo contiene las 32 entidades', () => {
  assert.equal(states.length, 32);
});
