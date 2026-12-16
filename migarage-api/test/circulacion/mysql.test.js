// Integración con MySQL/MariaDB real. Solo corre si defines DB_TEST_NAME (base vacía de pruebas):
//   DB_USER=root DB_TEST_NAME=circula_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearPool } from '../../src/compartido/infraestructura/mysql/pool.js';
import { crearRepositorioCirculacionMysql } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMysql.js';
import { crearRepositorioConsultasMysql } from '../../src/contextos/multas/infraestructura/persistencia/RepositorioConsultasMysql.js';
import { crearRegistroMultasMysql } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMysql.js';
import { REGLAS_DEFAULT } from '../../src/contextos/circulacion/dominio/reglas.js';
import { listarMigraciones, aplicar } from '../../src/migrar.js';

const activo = Boolean(process.env.DB_TEST_NAME);
let repo, pool;

before(async () => {
  if (!activo) return;
  pool = crearPool({ database: process.env.DB_TEST_NAME, multipleStatements: true });
  repo = crearRepositorioCirculacionMysql({ pool });
  for (const f of (await listarMigraciones('down')).reverse()) await aplicar(pool, f);
  for (const f of await listarMigraciones('up')) await aplicar(pool, f);
});
after(async () => {
  if (!activo) return;
  for (const f of (await listarMigraciones('down')).reverse()) await aplicar(pool, f);
  const [tablas] = await pool.query('SHOW TABLES');
  assert.equal(tablas.length, 0, 'los _down deben dejar la base vacía');
  await pool.end();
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

test('repositorio MySQL de multas', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  const multas = crearRepositorioConsultasMysql({ pool });
  assert.equal(await multas.ultima('CMX', 'ABC1234'), null);
  const res = {
    estado: 'CMX', placa: 'ABC1234', fuente: 'prueba', consultado_en: '2026-12-07T15:00:00.123Z', total_multas: 1, monto_total: 2262.8,
    multas: [{ folio: '03123456', fecha: '12/09/2026', motivo: 'Estacionarse', monto: '$2,262.80', monto_numero: 2262.8, estatus: 'NO PAGADA' }],
  };
  await multas.guardar(res, 'u:1');
  await multas.guardar({ ...res, consultado_en: '2026-12-07T16:00:00.000Z', total_multas: 0, monto_total: 0, multas: [] }, 'u:1');
  const u = await multas.ultima('CMX', 'ABC1234');
  assert.equal(u.consultado_en, '2026-12-07T16:00:00.000Z');
  assert.equal(u.total_multas, 0);
  const [[d]] = await pool.query('SELECT COUNT(*) n FROM multas_detalle');
  assert.equal(Number(d.n), 1);
});

test('registro MySQL de multas (Morelos): importación, upsert y estado de la fuente', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  const registro = crearRegistroMultasMysql({ pool });
  assert.equal((await registro.estadoFuente('MOR')).estado, 'sin_configurar');
  const id = await registro.iniciarImportacion('MOR');
  const fila = {
    idExterno: 'MOR-1', placa: 'ABC1234', folio: 'F1', motivo: 'Exceso de velocidad', montoNumero: 250.5, fecha: '2026-01-15 10:30:00',
    estatus: 'pendiente', autoridadTipo: 'municipal', autoridad: 'Tránsito Cuernavaca', municipio: 'Cuernavaca',
  };
  await registro.guardarMulta('MOR', fila);
  await registro.guardarMulta('MOR', { ...fila, estatus: 'pagada' }); // mismo idExterno: actualiza
  await registro.terminarImportacion(id, { estatus: 'exito', leidas: 2, insertadas: 2, rechazadas: 0, errores: [] });
  await registro.actualizarEstadoFuente('MOR', 'disponible', new Date('2026-12-16T12:00:00Z'));
  const multas = await registro.buscarPorPlaca('MOR', 'ABC1234');
  assert.equal(multas.length, 1);
  assert.equal(multas[0].estatus, 'pagada');
  assert.equal(multas[0].montoNumero, 250.5);
  const f = await registro.estadoFuente('MOR');
  assert.equal(f.estado, 'disponible');
  assert.equal(f.ultimaSincronizacion, '2026-12-16T12:00:00Z');
});
