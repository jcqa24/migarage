// Pruebas del dominio y del caso de uso de verificación, sin HTTP ni Express.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorDominio } from '../../src/compartido/dominio/ErrorDominio.js';
import { TipoVehiculo } from '../../src/compartido/dominio/TipoVehiculo.js';
import { PeriodoVerificacion } from '../../src/contextos/verificacion/dominio/PeriodoVerificacion.js';
import { determinarVerificacion } from '../../src/contextos/verificacion/dominio/calendario.js';
import { crearCasosVerificacion } from '../../src/contextos/verificacion/aplicacion/casos-de-uso.js';
import { RepositorioCalendariosMemoria } from '../../src/contextos/verificacion/infraestructura/persistencia/RepositorioCalendariosMemoria.js';

/** @param {() => unknown} fn @param {string} codigo */
const fallaCon = async (fn, codigo) => assert.rejects(async () => fn(), (e) => e instanceof ErrorDominio && e.codigo === codigo);

const BASE = { entidad: 'CMX', anio: 2027, tiposVehiculo: ['particular'], terminaciones: ['5', '6'], estatus: 'programada', inicio: '2027-01-01', fin: '2027-02-28', fuente: 'Gaceta Oficial (prueba)' };
const CRITERIOS = { entidad: 'CMX', anio: 2027, tipoVehiculo: 'particular', terminacion: '5', municipio: null };

test('TipoVehiculo: tres valores en español', () => {
  assert.equal(TipoVehiculo.crear(' Carga ').valor, 'carga');
  assert.throws(() => TipoVehiculo.crear(''), { codigo: 'TIPO_VEHICULO_REQUERIDO' });
  assert.throws(() => TipoVehiculo.crear('private'), { codigo: 'TIPO_VEHICULO_INVALIDO' });
});

test('PeriodoVerificacion: exige fuente oficial y datos coherentes', () => {
  assert.ok(new PeriodoVerificacion(BASE));
  const casos = [
    { fuente: '' },
    { estatus: 'scheduled' },
    { tiposVehiculo: ['private'] },
    { terminaciones: ['10'] },
    { inicio: null },                          // programada sin fechas
    { inicio: '2027-03-01' },                  // inicio después de fin
    { fin: '28/02/2027' },
    { entidad: 'cdmx' },
  ];
  for (const cambio of casos) assert.throws(() => new PeriodoVerificacion({ ...BASE, ...cambio }), { codigo: 'PERIODO_INVALIDO' }, JSON.stringify(cambio));
  assert.ok(new PeriodoVerificacion({ ...BASE, estatus: 'exento', inicio: null, fin: null }));
});

test('determinarVerificacion: sin periodo aplicable es pendiente, sin fechas', () => {
  const r = determinarVerificacion([new PeriodoVerificacion(BASE)], { ...CRITERIOS, terminacion: '1' });
  assert.equal(r.estatus, 'pendiente');
  assert.equal(r.periodo, null);
  assert.equal(r.fuente, null);
  assert.equal(r.terminacion, '1');
  assert.match(r.mensaje, /no significa que el vehículo esté exento/);
});

test('determinarVerificacion: encuentra el periodo por terminación, tipo y comodín', () => {
  const r = determinarVerificacion([new PeriodoVerificacion(BASE)], CRITERIOS);
  assert.equal(r.estatus, 'programada');
  assert.deepEqual(r.periodo, { inicio: '2027-01-01', fin: '2027-02-28' });
  assert.equal(r.fuente, 'Gaceta Oficial (prueba)');
  assert.equal(determinarVerificacion([new PeriodoVerificacion(BASE)], { ...CRITERIOS, tipoVehiculo: 'carga' }).estatus, 'pendiente');
  const todos = new PeriodoVerificacion({ ...BASE, terminaciones: ['*'], estatus: 'voluntaria', inicio: null, fin: null });
  assert.equal(determinarVerificacion([todos], { ...CRITERIOS, terminacion: '0' }).estatus, 'voluntaria');
});

test('determinarVerificacion: un periodo municipal gana sobre el estatal', () => {
  const estatal = new PeriodoVerificacion(BASE);
  const municipal = new PeriodoVerificacion({ ...BASE, municipio: 'Coyoacán', inicio: '2027-05-01', fin: '2027-06-30' });
  assert.equal(determinarVerificacion([estatal, municipal], { ...CRITERIOS, municipio: 'Coyoacán' }).periodo.inicio, '2027-05-01');
  assert.equal(determinarVerificacion([estatal, municipal], { ...CRITERIOS, municipio: 'Tlalpan' }).periodo.inicio, '2027-01-01');
  assert.equal(determinarVerificacion([estatal, municipal], CRITERIOS).periodo.inicio, '2027-01-01');
});

test('caso de uso consultarCalendario: valida, exige estado soportado y usa el repositorio', async () => {
  const repositorio = new RepositorioCalendariosMemoria({ periodos: [BASE], entidades: ['CMX'] });
  const casos = crearCasosVerificacion({ repositorio, anio: 2027 });

  const r = await casos.consultarCalendario({ estado: 'cdmx', placa: 'abc-1235', tipoVehiculo: 'particular', municipio: '  ' });
  assert.equal(r.entidad.clave, 'CMX');
  assert.equal(r.placa.valor, 'ABC1235');
  assert.equal(r.municipio, null);
  assert.equal(r.verificacion.estatus, 'programada');

  await fallaCon(() => casos.consultarCalendario({ estado: 'MOR', placa: 'ABC1235', tipoVehiculo: 'particular' }), 'ESTADO_NO_SOPORTADO');
  await fallaCon(() => casos.consultarCalendario({ estado: 'XYZ', placa: 'ABC1235', tipoVehiculo: 'particular' }), 'ESTADO_INVALIDO');
  await fallaCon(() => casos.consultarCalendario({ estado: 'CMX', placa: 'ABCDEFG', tipoVehiculo: 'particular' }), 'PLACA_INVALIDA');
  await fallaCon(() => casos.consultarCalendario({ estado: 'CMX', placa: 'ABC1235', tipoVehiculo: 'carga', municipio: 'X' }), 'MUNICIPIO_INVALIDO');

  assert.deepEqual((await casos.listarEstados()).map((e) => e.clave), ['CMX']);
});

test('el repositorio en memoria rechaza un catálogo mal cargado al crearse', () => {
  assert.throws(() => new RepositorioCalendariosMemoria({ periodos: [{ ...BASE, fuente: '' }] }), { codigo: 'PERIODO_INVALIDO' });
});

test('el catálogo real (2026 y 2027) se carga sin errores', () => {
  assert.ok(new RepositorioCalendariosMemoria());
});

test('con dos semestres elige el periodo vigente o el próximo; si ya pasaron, el último', () => {
  const s1 = new PeriodoVerificacion({ ...BASE, inicio: '2027-01-01', fin: '2027-02-28' });
  const s2 = new PeriodoVerificacion({ ...BASE, inicio: '2027-07-01', fin: '2027-08-31' });
  const en = (hoy) => determinarVerificacion([s2, s1], { ...CRITERIOS, hoy }).periodo.inicio;
  assert.equal(en('2027-02-10'), '2027-01-01'); // vigente
  assert.equal(en('2027-04-15'), '2027-07-01'); // próximo
  assert.equal(en('2027-12-20'), '2027-07-01'); // ya pasaron ambos
  assert.equal(determinarVerificacion([s2, s1], CRITERIOS).periodo.inicio, '2027-01-01'); // sin fecha: el primero
});

test('calendario oficial CDMX 2026: el 17 de diciembre de 2026', async () => {
  const casos = crearCasosVerificacion({ repositorio: new RepositorioCalendariosMemoria(), anio: 2026, ahora: () => new Date('2026-12-17T18:00:00Z') });
  const consultar = (placa, tipoVehiculo = 'particular') => casos.consultarCalendario({ estado: 'CMX', placa, tipoVehiculo });
  const azul = (await consultar('ABC1230')).verificacion; // 9 o 0: noviembre y diciembre
  assert.deepEqual(azul.periodo, { inicio: '2026-11-01', fin: '2026-12-31' });
  assert.match(azul.fuente, /No\. 1892/);
  const amarillo = (await consultar('ABC1235', 'carga')).verificacion; // 5 o 6: ya pasó julio y agosto
  assert.deepEqual(amarillo.periodo, { inicio: '2026-07-01', fin: '2026-08-31' });
  const r = await consultar('ABC1231', 'transporte_publico');
  assert.equal(r.anio, 2026);
  assert.deepEqual(r.verificacion.periodo, { inicio: '2026-10-01', fin: '2026-11-30' });
});
