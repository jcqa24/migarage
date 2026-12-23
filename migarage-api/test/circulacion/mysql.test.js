// Integración con MySQL/MariaDB real. Solo corre si defines DB_TEST_NAME (base vacía de pruebas):
//   DB_USER=root DB_TEST_NAME=circula_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearPool } from '../../src/compartido/infraestructura/mysql/pool.js';
import { crearRepositorioCirculacionMysql } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMysql.js';
import { crearRepositorioConsultasMysql } from '../../src/contextos/multas/infraestructura/persistencia/RepositorioConsultasMysql.js';
import { crearRegistroMultasMysql } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMysql.js';
import { crearRepositorioFlotaMysql } from '../../src/contextos/flota/infraestructura/persistencia/RepositorioFlotaMysql.js';
import { crearRepositorioEnviosMysql, crearRepositorioTelefonosMysql } from '../../src/contextos/notificaciones/infraestructura/persistencia/RepositoriosNotificacionesMysql.js';
import { aplicarLecturas, crearRegistro } from '../../src/contextos/flota/dominio/VehiculoCliente.js';
import { REGLAS_DEFAULT } from '../../src/contextos/circulacion/dominio/reglas.js';
import { listarMigraciones, aplicar } from '../../src/migrar.js';

const activo = Boolean(process.env.DB_TEST_NAME);
let repo, pool;

before(async () => {
  if (!activo) return;
  pool = crearPool({ database: process.env.DB_TEST_NAME, multipleStatements: true });
  repo = crearRepositorioCirculacionMysql({ pool });
  // En una base vacía no hay nada que deshacer (y algunos _down actualizan tablas que aún no existen).
  const [previas] = await pool.query('SHOW TABLES');
  if (previas.length) for (const f of (await listarMigraciones('down')).reverse()) await aplicar(pool, f);
  for (const f of await listarMigraciones('up')) await aplicar(pool, f);
});
after(async () => {
  if (!activo) return;
  try {
    for (const f of (await listarMigraciones('down')).reverse()) await aplicar(pool, f);
    const [tablas] = await pool.query('SHOW TABLES');
    assert.equal(tablas.length, 0, 'los _down deben dejar la base vacía');
  } finally {
    await pool.end(); // sin esto, un fallo deja el proceso colgado
  }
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

test('repositorio MySQL de flota: ida y vuelta, reemplazo de multas y borrado', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  const flota = crearRepositorioFlotaMysql({ pool });
  const en = new Date('2026-12-22T07:00:00.123Z');
  const registro = crearRegistro({ cliente_id: '7', placa: 'ABC1234', tipo_vehiculo: 'auto', holograma: '1' });
  const v = await flota.guardarRegistro(registro, en);
  assert.deepEqual(await flota.idsSinSincronizarDesde(en), [v.id]);

  const multa = { folio: '03123456', fecha: '12/09/2026', motivo: 'Estacionarse', monto: '$2,262.80', monto_numero: 2262.8, estatus: 'NO PAGADA', autoridad: null };
  const documento = {
    total_multas: 1, monto_total: 2262.8, cobertura: 'completa', mensaje_cobertura: null, fuente: 'SAF', consultado_en: en.toISOString(), multas: [multa], tenencia: 'con_adeudos',
  };
  const lleno = aplicarLecturas(v, {
    circulacion: { ok: true, datos: { dia: 'miércoles', sabados: null, descripcion: 'x', desde: '2026-12-22', hasta: '2027-01-20', fechas: [{ fecha: '2026-12-23', dia: 'miércoles' }] } },
    multas: { CMX: { ok: true, datos: documento }, MOR: { ok: false, fallo: { codigo: 'REQUIERE_CAPTCHA', mensaje: 'x' } } },
    repuve: { ok: true, datos: { estatus: 'completada', vehiculo: { marca: 'Kia' }, alertas: [{ tipo: 'robo' }], mensaje: null, consultadoEn: en.toISOString() } },
  }, en);
  await flota.guardarSituacion(lleno, ['CMX']);
  assert.deepEqual(await flota.obtener('7', 'ABC1234'), lleno);
  assert.deepEqual(await flota.idsSinSincronizarDesde(en), []);
  assert.equal((await flota.listarConError('REQUIERE_CAPTCHA')).length, 1);
  assert.equal((await flota.listarConError('OTRO')).length, 0);

  // sin entidades no se toca el detalle; con CMX se reemplaza, no se acumula
  await flota.guardarSituacion(lleno, []);
  await flota.guardarSituacion(lleno, ['CMX']);
  const [[fila]] = await pool.query('SELECT COUNT(*) n, MAX(fecha) fecha, MAX(monto) monto FROM multas');
  assert.deepEqual([Number(fila.n), fila.fecha, Number(fila.monto)], [1, '12/09/2026', 2262.8]);

  // registrar otra vez cambia los datos del cliente y conserva lo sincronizado
  const otra = await flota.guardarRegistro({ ...registro, holograma: '0' }, new Date());
  assert.deepEqual(otra, { ...lleno, holograma: '0' });

  const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]);
  await flota.guardarBoleta(v.id, '2026-2', { mime: 'image/png', contenido: Buffer.from('x') }, new Date(0));
  await flota.guardarBoleta(v.id, '2026-2', { mime: 'application/pdf', contenido: pdf }, en);
  assert.deepEqual([...await flota.boletasDe([v.id], '2026-2')], [[v.id, { mime: 'application/pdf', subidaEn: en.toISOString() }]]);
  assert.equal((await flota.boletasDe([v.id], '2027-1')).size, 0); // otro semestre: hay que subir otra
  assert.deepEqual((await flota.obtenerBoleta(v.id, '2026-2')).contenido, pdf);

  await flota.guardarRegistro({ ...registro, clienteId: '8' }, en);
  await flota.guardarRegistro(crearRegistro({ cliente_id: '8', placa: 'MOT12', tipo_vehiculo: 'moto' }), en);
  assert.deepEqual((await flota.listarAutos()).map((a) => [a.clienteId, a.placa, a.holograma, a.discapacidad]), [['7', 'ABC1234', '0', false], ['8', 'ABC1234', '1', false]]);
  assert.deepEqual((await flota.listarPorPlaca('ABC1234')).map((x) => x.clienteId), ['7', '8']);
  assert.equal(await flota.eliminar('7', 'ABC1234'), true);
  assert.equal(await flota.eliminar('7', 'ABC1234'), false);
  const [[quedan]] = await pool.query('SELECT (SELECT COUNT(*) FROM multas) + (SELECT COUNT(*) FROM verificacion_boletas) n');
  assert.equal(Number(quedan.n), 0); // borrado en cascada
  await flota.guardarSituacion(lleno, ['CMX']); // borrado durante una sincronización: no falla
});

test('repositorios MySQL de notificaciones: teléfonos de SIGEV y un solo envío por día', { skip: !activo && 'define DB_TEST_NAME para correrlo' }, async () => {
  await pool.query('CREATE TABLE ent_token_notificaciones_contribuyente (id INT AUTO_INCREMENT PRIMARY KEY, value VARCHAR(300) NULL, ent_contribuyente_id INT NOT NULL)'); // la crea SIGEV
  try {
    await pool.query("INSERT INTO ent_token_notificaciones_contribuyente (value, ent_contribuyente_id) VALUES ('a', 7), ('a', 7), ('b', 7), (NULL, 7), ('c', 8)");
    const telefonos = crearRepositorioTelefonosMysql({ pool });
    assert.deepEqual([...await telefonos.de(['7', '9', 'no-numerico'])], [['7', ['a', 'b']]]);
    assert.equal((await telefonos.de([])).size, 0);
  } finally {
    await pool.query('DROP TABLE ent_token_notificaciones_contribuyente');
  }
  const envios = crearRepositorioEnviosMysql({ pool });
  const k = { clienteId: '7', tipo: 'circulacion_diaria', fecha: '2026-12-22' };
  const aviso = { titulo: '🚫 Hoy no circula', cuerpo: 'x' };
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => envios.reservar(k, aviso, new Date()))).then((r) => r.filter(Boolean).length), 1);
  assert.equal(await envios.reservar({ ...k, fecha: '2026-12-23' }, aviso, new Date()), true);
  await envios.liberar(k);
  assert.equal(await envios.reservar(k, aviso, new Date()), true);
});
