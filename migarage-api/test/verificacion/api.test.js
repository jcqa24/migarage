// Contrato HTTP de /v1/verificacion.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearModuloVerificacion } from '../../src/contextos/verificacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';
import { RepositorioCalendariosMemoria } from '../../src/contextos/verificacion/infraestructura/persistencia/RepositorioCalendariosMemoria.js';

const SECRETO = 'secreto-de-prueba';
const AUTH = { Authorization: `Bearer ${jwt.sign({ sub: 'u1' }, SECRETO, { expiresIn: '5m' })}` };
let server, base;

before(() => {
  const repositorio = new RepositorioCalendariosMemoria({
    entidades: ['CMX'],
    periodos: [{ entidad: 'CMX', anio: 2027, tiposVehiculo: ['particular'], terminaciones: ['5'], estatus: 'programada', inicio: '2027-01-01', fin: '2027-02-28', tipoPrograma: 'semestral', fuente: 'Gaceta (prueba)' }],
  });
  server = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba(),
      verificacion: crearModuloVerificacion({ repositorio, anio: 2027 }),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
    paginaPrueba: false,
  }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const get = (ruta, headers = AUTH) => fetch(base + ruta, { headers });
const calendario = (qs) => get(`/v1/verificacion/calendario?${new URLSearchParams(qs)}`);

test('requiere bearer token', async () => {
  assert.equal((await get('/v1/verificacion/estados', {})).status, 401);
  assert.equal((await get('/v1/verificacion/calendario?estado=CMX&placa=ABC1234&tipo_vehiculo=particular', {})).status, 401);
});

test('las rutas anteriores en inglés ya no existen', async () => {
  assert.equal((await get('/api/v1/states')).status, 404);
  assert.equal((await get('/api/v1/verification/calendar?state=CMX&plate=ABC1234&vehicleType=private')).status, 404);
});

test('GET /v1/verificacion/estados', async () => {
  const r = await get('/v1/verificacion/estados');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { total: 1, datos: [{ clave: 'CMX', nombre: 'Ciudad de México' }] });
});

test('GET /v1/verificacion/calendario: periodo programado, en español', async () => {
  const r = await calendario({ estado: 'cmx', placa: 'abc-1235', tipo_vehiculo: 'particular' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    estado: { clave: 'CMX', nombre: 'Ciudad de México', base: 'estado_registro' },
    placa: 'ABC1235', tipo_vehiculo: 'particular', municipio: null, anio: 2027,
    verificacion: { estatus: 'programada', terminacion: '5', periodo: { inicio: '2027-01-01', fin: '2027-02-28' }, tipo_programa: 'semestral', fuente: 'Gaceta (prueba)', mensaje: null },
  });
});

test('GET /v1/verificacion/calendario: pendiente cuando no hay periodo', async () => {
  const j = await (await calendario({ estado: 'CMX', placa: 'ABC1234', tipo_vehiculo: 'particular' })).json();
  assert.equal(j.verificacion.estatus, 'pendiente');
  assert.equal(j.verificacion.periodo, null);
  assert.equal(j.verificacion.terminacion, '4');
});

test('GET /v1/verificacion/calendario: errores con el formato único', async () => {
  const casos = [
    [{ estado: 'CMX', tipo_vehiculo: 'particular' }, 400, 'PLACA_REQUERIDA'],
    [{ estado: 'CMX', placa: 'ABCDEFG', tipo_vehiculo: 'particular' }, 400, 'PLACA_INVALIDA'],
    [{ estado: 'CMX', placa: 'ABC123456', tipo_vehiculo: 'particular' }, 400, 'PLACA_INVALIDA'],
    [{ placa: 'ABC1234', tipo_vehiculo: 'particular' }, 400, 'ESTADO_REQUERIDO'],
    [{ estado: 'XYZ', placa: 'ABC1234', tipo_vehiculo: 'particular' }, 400, 'ESTADO_INVALIDO'],
    [{ estado: 'MOR', placa: 'ABC1234', tipo_vehiculo: 'particular' }, 400, 'ESTADO_NO_SOPORTADO'],
    [{ estado: 'CMX', placa: 'ABC1234' }, 400, 'TIPO_VEHICULO_REQUERIDO'],
    [{ estado: 'CMX', placa: 'ABC1234', tipo_vehiculo: 'private' }, 400, 'TIPO_VEHICULO_INVALIDO'],
    [{ estado: 'CMX', placa: 'ABC1234', tipo_vehiculo: 'carga', municipio: 'X' }, 400, 'MUNICIPIO_INVALIDO'],
  ];
  for (const [qs, status, codigo] of casos) {
    const r = await calendario(qs);
    assert.equal(r.status, status, JSON.stringify(qs));
    const j = await r.json();
    assert.equal(j.error.codigo, codigo, JSON.stringify(qs));
    assert.equal(typeof j.error.mensaje, 'string');
  }
});
