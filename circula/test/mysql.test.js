// Integración con MySQL/MariaDB real. Solo corre si defines DB_TEST_NAME (base vacía de pruebas):
//   DB_USER=root DB_TEST_NAME=circula_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearRepoMysql } from '../src/repos/mysql.js';
import { REGLAS_DEFAULT } from '../src/reglas.js';
import { listarMigraciones, aplicar } from '../src/repos/migrar.js';

const activo = Boolean(process.env.DB_TEST_NAME);
let repo;

before(async () => {
  if (!activo) return;
  repo = crearRepoMysql({ database: process.env.DB_TEST_NAME, multipleStatements: true });
  for (const f of (await listarMigraciones('down')).reverse()) await aplicar(repo.pool, f);
  for (const f of await listarMigraciones('up')) await aplicar(repo.pool, f);
});
after(async () => {
  if (!activo) return;
  for (const f of (await listarMigraciones('down')).reverse()) await aplicar(repo.pool, f);
  const [tablas] = await repo.pool.query('SHOW TABLES');
  assert.equal(tablas.length, 0, 'los _down deben dejar la base vacía');
  await repo.cerrar();
});

test('repositorio MySQL', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  await repo.guardarVehiculo({ placa: 'MAB1235', holograma: '1', discapacidad: false });
  assert.deepEqual(await repo.obtenerVehiculo('MAB1235'), { placa: 'MAB1235', holograma: '1', discapacidad: false });

  const c = { fecha: '2026-12-01', fase: '1', restricciones: [{ hologramas: ['2'] }], fuente: 'manual', notas: null };
  await repo.guardarContingencia(c);
  assert.equal(await repo.guardarContingencia({ ...c, fase: '2', fuente: 'automatica' }, { respetarManual: true }), false);
  assert.deepEqual(await repo.contingenciasEntre('2026-12-01', '2026-12-01'), [c]);
  assert.equal(await repo.eliminarContingencia('2026-12-01', { soloFuente: 'automatica' }), false);
  assert.equal(await repo.eliminarContingencia('2026-12-01'), true);

  await repo.guardarSuspension({ fecha: '2026-12-25', motivo: 'Navidad' });
  assert.deepEqual(await repo.suspensionesEntre('2026-12-01', '2026-12-31'), [{ fecha: '2026-12-25', motivo: 'Navidad' }]);
  assert.equal(await repo.eliminarVehiculo('MAB1235'), true);
});

const ordenar = (r) => ({
  ...r,
  sabados: [...r.sabados].sort((a, b) => `${a.holograma}${a.paridad}${a.numero}`.localeCompare(`${b.holograma}${b.paridad}${b.numero}`)),
  contingencia: Object.fromEntries(Object.entries(r.contingencia).map(([f, xs]) => [f, [...xs].sort((a, b) => a.holograma.localeCompare(b.holograma))])),
});

test('reglas: el seed SQL coincide con REGLAS_DEFAULT y guardarReglas hace round-trip', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  const esperado = ordenar(JSON.parse(JSON.stringify(REGLAS_DEFAULT)));
  assert.deepEqual(ordenar(JSON.parse(JSON.stringify(await repo.obtenerReglas()))), esperado);
  const otras = structuredClone(REGLAS_DEFAULT);
  otras.horario.fin = '23:00';
  await repo.guardarReglas(otras);
  assert.equal((await repo.obtenerReglas()).horario.fin, '23:00');
});
