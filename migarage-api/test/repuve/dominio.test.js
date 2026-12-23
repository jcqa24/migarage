// Reglas del contexto REPUVE: criterio de búsqueda, resultado y traducción del proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CriterioBusqueda } from '../../src/contextos/repuve/dominio/CriterioBusqueda.js';
import { validarResultado } from '../../src/contextos/repuve/dominio/resultado.js';
import { interpretarRespuesta, crearFuenteRepuveHttp } from '../../src/contextos/repuve/infraestructura/externos/FuenteRepuveHttp.js';

const codigoDe = (fn) => { try { fn(); } catch (e) { return e.codigo; } return null; };

test('CriterioBusqueda normaliza placa, NIV, NCI y folio', () => {
  assert.deepEqual(CriterioBusqueda.crear('PLACA', ' abc-1234 ').toJSON(), { tipo: 'placa', valor: 'ABC1234' });
  assert.deepEqual(CriterioBusqueda.crear('niv', '3vw1k1aj5em-123456').toJSON(), { tipo: 'niv', valor: '3VW1K1AJ5EM123456' });
  assert.deepEqual(CriterioBusqueda.crear('nci', 'ab 12-3').toJSON(), { tipo: 'nci', valor: 'AB12-3' });
  assert.deepEqual(CriterioBusqueda.crear('folio', '0001').toJSON(), { tipo: 'folio', valor: '0001' });
});

test('CriterioBusqueda rechaza datos inválidos con códigos estables', () => {
  assert.equal(codigoDe(() => CriterioBusqueda.crear(undefined, 'ABC1234')), 'TIPO_BUSQUEDA_REQUERIDO');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('vin', 'ABC1234')), 'TIPO_BUSQUEDA_INVALIDO');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('placa', '  ')), 'VALOR_REQUERIDO');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('placa', 'ABCDEFG')), 'PLACA_INVALIDA');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('niv', '123')), 'NIV_INVALIDO');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('nci', 'A'.repeat(21))), 'NCI_INVALIDO');
  assert.equal(codigoDe(() => CriterioBusqueda.crear('folio', 'A/1')), 'FOLIO_INVALIDO');
});

test('validarResultado no da por limpio un estatus ambiguo', () => {
  assert.equal(codigoDe(() => validarResultado(null)), 'RESPUESTA_NO_RECONOCIDA');
  assert.equal(codigoDe(() => validarResultado({ estatus: 'ok' })), 'RESPUESTA_NO_RECONOCIDA');
  assert.equal(codigoDe(() => validarResultado({ estatus: 'completada', alertas: 'robo' })), 'RESPUESTA_NO_RECONOCIDA');
  assert.equal(codigoDe(() => validarResultado({ estatus: 'no_encontrado', vehiculo: { marca: 'X' } })), 'RESPUESTA_NO_RECONOCIDA');
  assert.deepEqual(validarResultado({ estatus: 'no_encontrado' }), {
    estatus: 'no_encontrado', vehiculo: null, alertas: [], mensaje: null, respuestaOriginal: undefined,
  });
});

test('interpretarRespuesta traduce el contrato del proveedor', () => {
  const d = { status: 'completed', vehicle: { marca: 'Nissan' }, alerts: [{ tipo: 'robo' }], message: 'ok' };
  assert.deepEqual(interpretarRespuesta(d), {
    estatus: 'completada', vehiculo: { marca: 'Nissan' }, alertas: [{ tipo: 'robo' }], mensaje: 'ok', respuestaOriginal: d,
  });
  assert.equal(interpretarRespuesta({ status: 'not_found' }).estatus, 'no_encontrado');
  assert.equal(codigoDe(() => interpretarRespuesta({ status: 'processing' })), 'RESPUESTA_NO_RECONOCIDA');
  assert.equal(codigoDe(() => interpretarRespuesta([])), 'RESPUESTA_NO_RECONOCIDA');
});

test('FuenteRepuveHttp: sin URL o API key no hay fuente', () => {
  assert.equal(crearFuenteRepuveHttp({ url: '', apiKey: 'k' }), null);
  assert.equal(crearFuenteRepuveHttp({ url: 'https://x', apiKey: '' }), null);
});

test('FuenteRepuveHttp envía el criterio con la API key y traduce errores', async () => {
  let peticion;
  const fuente = crearFuenteRepuveHttp({
    url: 'https://proveedor.test/repuve', apiKey: 'secreta', encabezado: 'X-Key', nombre: 'prueba',
    fetchImpl: async (url, init) => { peticion = { url, init }; return Response.json({ status: 'not_found' }); },
  });
  const r = await fuente.consultar(CriterioBusqueda.crear('placa', 'ABC1234'));
  assert.equal(r.estatus, 'no_encontrado');
  assert.equal(peticion.url, 'https://proveedor.test/repuve');
  assert.equal(peticion.init.headers['X-Key'], 'secreta');
  assert.deepEqual(JSON.parse(peticion.init.body), { tipo_busqueda: 'placa', valor: 'ABC1234' });

  const con = (fetchImpl) => crearFuenteRepuveHttp({ url: 'https://x', apiKey: 'k', fetchImpl });
  const criterio = CriterioBusqueda.crear('placa', 'ABC1234');
  const codigo = async (f) => { try { await f.consultar(criterio); } catch (e) { return e.codigo; } return null; };
  assert.equal(await codigo(con(async () => new Response('x', { status: 500 }))), 'REPUVE_NO_DISPONIBLE');
  assert.equal(await codigo(con(async () => new Response('<html>', { status: 200 }))), 'RESPUESTA_NO_RECONOCIDA');
  assert.equal(await codigo(con(async () => { throw new TypeError('fetch failed'); })), 'REPUVE_NO_DISPONIBLE');
  assert.equal(await codigo(con(async () => { throw new DOMException('t', 'TimeoutError'); })), 'TIEMPO_AGOTADO');
});

test('crearCasosRepuve: una consulta pagada por vehículo y día de CDMX, también con peticiones simultáneas', async () => {
  const { crearCasosRepuve } = await import('../../src/contextos/repuve/aplicacion/casos-de-uso.js');
  const { crearRepositorioRepuveMemoria } = await import('../../src/contextos/repuve/infraestructura/persistencia/RepositorioRepuveMemoria.js');
  let pagadas = 0;
  /** @type {(v?: unknown) => void} */
  let soltar = () => {};
  const fuente = {
    nombre: 'prueba',
    async consultar() {
      pagadas++;
      await new Promise((r) => { soltar = r; });
      return { estatus: 'completada', vehiculo: null, alertas: [], mensaje: null };
    },
  };
  const reloj = { ahora: new Date('2026-12-21T15:00:00Z') };
  const casos = crearCasosRepuve({ fuente, repositorio: crearRepositorioRepuveMemoria(), ahora: () => reloj.ahora });

  const a = casos.consultar({ tipo: 'placa', valor: 'ABC1234', usuario: 'a' });
  const b = casos.consultar({ tipo: 'placa', valor: 'abc-1234', usuario: 'b' });
  await new Promise((r) => setImmediate(r));
  soltar();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(pagadas, 1);
  assert.equal(ra.desdeCache, false);
  assert.equal(rb.desdeCache, true);
  assert.equal(rb.id, ra.id);

  reloj.ahora = new Date('2026-12-22T05:59:00Z'); // 23:59 en CDMX
  assert.equal((await casos.consultar({ tipo: 'placa', valor: 'ABC1234', usuario: 'c' })).desdeCache, true);
  assert.equal(pagadas, 1);

  reloj.ahora = new Date('2026-12-22T06:00:00Z'); // día siguiente
  const manana = casos.consultar({ tipo: 'placa', valor: 'ABC1234', usuario: 'c' });
  await new Promise((r) => setImmediate(r));
  soltar();
  assert.equal((await manana).desdeCache, false);
  assert.equal(pagadas, 2);
});
