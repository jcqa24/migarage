// Casos de uso de flota: registrar los vehículos de los clientes, leer su situación guardada
// y sincronizarla contra las fuentes. Las lecturas nunca consultan una fuente externa.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { EntidadFederativa } from '../../../compartido/dominio/EntidadFederativa.js';
import { Placa } from '../../../compartido/dominio/Placa.js';
import { crearBoleta, semestreDe } from '../dominio/Boleta.js';
import { ENTIDADES_MULTAS, aplicarLecturas, crearRegistro } from '../dominio/VehiculoCliente.js';

/** @typedef {import('../dominio/VehiculoCliente.js').VehiculoCliente} VehiculoCliente */
/** @typedef {import('../dominio/VehiculoCliente.js').Lecturas} Lecturas */
/** @typedef {import('./puertos.js').MultasCompletadas} MultasCompletadas */
/** @typedef {import('./puertos.js').MultasConCaptcha} MultasConCaptcha */
/** @typedef {{ total: number, completos: number, conErrores: number, fallidos: number }} ResumenSincronizacion */

export const REQUIERE_CAPTCHA = 'REQUIERE_CAPTCHA';

/**
 * @param {object} deps
 * @param {import('./puertos.js').RepositorioFlota} deps.repositorio
 * @param {import('./puertos.js').ConsultorNoCircula} deps.circulacion
 * @param {import('./puertos.js').ConsultorMultas} deps.multas
 * @param {import('./puertos.js').ConsultorRepuve} deps.repuve
 * @param {import('./puertos.js').ConsultorVerificacion} deps.verificacion
 * @param {() => Date} [deps.ahora]
 * @param {import('./puertos.js').Bitacora} [deps.bitacora]
 */
export function crearCasosFlota({ repositorio, circulacion, multas, repuve, verificacion, ahora = () => new Date(), bitacora = { error: () => {} } }) {
  /**
   * Los errores con código se guardan tal cual; los inesperados se registran y no se exponen.
   * @template T
   * @param {string} fuente
   * @param {() => Promise<T>} fn
   * @returns {Promise<import('../dominio/VehiculoCliente.js').Lectura<T>>}
   */
  async function leer(fuente, fn) {
    try {
      return { ok: true, datos: await fn() };
    } catch (e) {
      if (e instanceof ErrorDominio) return { ok: false, fallo: { codigo: e.codigo, mensaje: e.message } };
      bitacora.error(`falló ${fuente}`, e);
      return { ok: false, fallo: { codigo: 'ERROR_INTERNO', mensaje: `No se pudo consultar ${fuente}.` } };
    }
  }

  /** @param {Pick<VehiculoCliente, 'tipoVehiculo' | 'placa' | 'holograma' | 'discapacidad'>} v */
  const leerCirculacion = (v) => leer('circulacion', async () => (v.tipoVehiculo === 'auto' ? circulacion.calcular(v) : null));

  /** @param {VehiculoCliente} v @returns {Promise<import('./puertos.js').Verificacion>} */
  async function calendarioDe(v) {
    const desconocido = (/** @type {string} */ mensaje) => ({ estatus: 'desconocido', anio: null, periodo: null, tipoPrograma: null, fuente: null, mensaje });
    if (v.tipoVehiculo === 'moto') return desconocido('El calendario de verificación cargado es para autos; no incluye motos.');
    const l = await leer('verificación', () => verificacion.consultar(v));
    return l.ok ? l.datos : desconocido(l.fallo.mensaje);
  }

  /**
   * Agrega la verificación a los vehículos que se van a entregar: el calendario que les toca y si el cliente
   * ya subió la boleta de este semestre. Sin boleta, un auto es 'no_verificado'; en motos no se afirma nada (null).
   * @param {VehiculoCliente[]} vehiculos
   */
  async function conVerificacion(vehiculos) {
    const semestre = semestreDe(ahora());
    const boletas = await repositorio.boletasDe(vehiculos.map((v) => v.id), semestre);
    return Promise.all(vehiculos.map(async (v) => {
      const boleta = boletas.get(v.id) ?? null;
      const estado = v.tipoVehiculo === 'moto' ? null : boleta ? 'verificado' : 'no_verificado';
      return { ...v, verificacion: { estado, semestre, boleta, ...(await calendarioDe(v)) } };
    }));
  }

  /** @param {string} clienteId @param {unknown} placa */
  async function buscar(clienteId, placa) {
    const v = await repositorio.obtener(clienteId, Placa.crear(placa).valor);
    if (!v) throw noEncontrado();
    return v;
  }

  /** @param {string} entidad @param {string} placa */
  const leerMultas = (entidad, placa) => leer(`multas ${entidad}`, async () => {
    const r = await multas.consultar({ entidad, placa });
    if (r.estatus === 'completada') return r.documento;
    throw new ErrorDominio(REQUIERE_CAPTCHA, 'El portal pide un CAPTCHA: un operador debe completar esta consulta.');
  });

  /**
   * Las consultas externas pueden tardar: el vehículo se relee al terminar para no pisar con datos viejos
   * un cambio de holograma o unas multas que un operador completó mientras tanto.
   * @param {number} id
   * @returns {Promise<VehiculoCliente | null>} null si ya no existe
   */
  async function sincronizar(id) {
    const previo = await repositorio.obtenerPorId(id);
    if (!previo) return null;
    const [datosRepuve, ...porEntidad] = await Promise.all([
      leer('REPUVE', () => repuve.consultar(previo.placa)),
      ...ENTIDADES_MULTAS.map((e) => leerMultas(e, previo.placa)),
    ]);
    const v = await repositorio.obtenerPorId(id);
    if (!v) return null;
    const lecturas = {
      circulacion: await leerCirculacion(v),
      repuve: datosRepuve,
      multas: Object.fromEntries(ENTIDADES_MULTAS.map((e, i) => [e, porEntidad[i]])),
    };
    const nuevo = aplicarLecturas(v, lecturas, ahora());
    await repositorio.guardarSituacion(nuevo, ENTIDADES_MULTAS.filter((e) => lecturas.multas[e].ok));
    return nuevo;
  }

  /** @param {unknown} texto */
  async function vehiculosConPlaca(texto) {
    const vehiculos = await repositorio.listarPorPlaca(Placa.crear(texto).valor);
    if (!vehiculos.length) throw noEncontrado();
    return vehiculos;
  }

  /**
   * Guarda unas multas recién confirmadas en todos los clientes que tienen esa placa.
   * @param {MultasCompletadas | MultasConCaptcha} r
   */
  async function guardarSiCompletada(r) {
    if (r.estatus !== 'completada') return r;
    const { estado: entidad, placa } = r.documento;
    for (const v of await repositorio.listarPorPlaca(placa)) {
      await repositorio.guardarSituacion(aplicarLecturas(v, { multas: { [entidad]: { ok: true, datos: r.documento } } }, ahora()), [entidad]);
    }
    return r;
  }

  const noEncontrado = () => new ErrorDominio('VEHICULO_NO_ENCONTRADO', 'Esta placa no está registrada. Regístrala en POST /v1/flota/vehiculos.');

  /** @type {Promise<ResumenSincronizacion> | null} */
  let enCurso = null;

  /** @param {Date} antesDe @returns {Promise<ResumenSincronizacion>} */
  async function recorrer(antesDe) {
    const ids = await repositorio.idsSinSincronizarDesde(antesDe);
    const resumen = { total: ids.length, completos: 0, conErrores: 0, fallidos: 0 };
    // De uno en uno: no hay prisa a la 1 a. m. y así no se satura ningún portal.
    for (const id of ids) {
      try {
        const v = await sincronizar(id);
        if (!v) continue; // lo borraron durante el recorrido
        if (Object.keys(v.errores).length) resumen.conErrores++;
        else resumen.completos++;
      } catch (e) {
        bitacora.error(`no se pudo guardar el vehículo ${id}`, e);
        resumen.fallidos++;
      }
    }
    return resumen;
  }

  return {
    /**
     * Registra un vehículo o actualiza sus datos. Hoy No Circula se calcula de inmediato (son reglas locales);
     * multas, tenencia y REPUVE llegan con la siguiente sincronización.
     * @param {Record<string, unknown>} datos
     */
    async registrar(datos) {
      const registro = crearRegistro(datos);
      const v = await repositorio.guardarRegistro(registro, ahora());
      const nuevo = { ...aplicarLecturas(v, { circulacion: await leerCirculacion(v) }, ahora()), sincronizadoEn: v.sincronizadoEn };
      await repositorio.guardarSituacion(nuevo, []);
      return (await conVerificacion([nuevo]))[0];
    },

    /** @param {string} clienteId */
    listar: async (clienteId) => conVerificacion(await repositorio.listarCliente(clienteId)),

    /** Autos de todos los clientes, para los avisos diarios. */
    autosRegistrados: () => repositorio.listarAutos(),

    /** @param {string} clienteId @param {unknown} placa */
    async obtener(clienteId, placa) {
      return (await conVerificacion([await buscar(clienteId, placa)]))[0];
    },

    /**
     * El cliente sube la boleta de este semestre (o la reemplaza): el auto queda verificado.
     * @param {{ clienteId: string, placa: unknown, contenido: Uint8Array | null }} d
     */
    async subirBoleta({ clienteId, placa, contenido }) {
      const v = await buscar(clienteId, placa);
      if (v.tipoVehiculo === 'moto') throw new ErrorDominio('VERIFICACION_SOLO_AUTOS', 'La boleta de verificación solo aplica a autos.');
      const en = ahora();
      await repositorio.guardarBoleta(v.id, semestreDe(en), crearBoleta(contenido), en);
      return (await conVerificacion([v]))[0];
    },

    /** Archivo de la boleta de este semestre. @param {string} clienteId @param {unknown} placa */
    async obtenerBoleta(clienteId, placa) {
      const b = await repositorio.obtenerBoleta((await buscar(clienteId, placa)).id, semestreDe(ahora()));
      if (!b) throw new ErrorDominio('BOLETA_NO_ENCONTRADA', 'No hay una boleta de verificación de este semestre.');
      return b;
    },

    /** @param {string} clienteId @param {unknown} placa */
    async eliminar(clienteId, placa) {
      if (!(await repositorio.eliminar(clienteId, Placa.crear(placa).valor))) throw noEncontrado();
    },

    /**
     * Sincroniza los vehículos cuyo último intento es anterior a `antesDe` (por defecto, todos).
     * Si ya hay una sincronización en curso, espera esa misma en lugar de empezar otra.
     * @param {{ antesDe?: Date }} [o]
     */
    sincronizarTodos({ antesDe = ahora() } = {}) {
      enCurso ??= recorrer(antesDe).finally(() => { enCurso = null; });
      return enCurso;
    },

    /** Vehículos cuyas multas esperan que un operador teclee el CAPTCHA. */
    pendientesDeCaptcha: () => repositorio.listarConError(REQUIERE_CAPTCHA),

    /**
     * Operador, paso 1: consulta las multas de una placa registrada. Puede devolver un CAPTCHA.
     * @param {{ placa: unknown, entidad: unknown }} d
     */
    async consultarMultas({ placa, entidad }) {
      const [v] = await vehiculosConPlaca(placa);
      return guardarSiCompletada(await multas.consultar({ entidad: EntidadFederativa.crear(entidad ?? 'CMX').clave, placa: v.placa }));
    },

    /**
     * Operador, paso 2: envía el texto del CAPTCHA. Si no coincide, devuelve uno nuevo.
     * @param {{ consultaId: string, captcha: unknown }} d
     */
    async resolverCaptcha(d) {
      return guardarSiCompletada(await multas.resolverCaptcha(d));
    },
  };
}
