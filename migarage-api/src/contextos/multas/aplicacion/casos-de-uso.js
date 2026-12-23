// Casos de uso del contexto de multas: consultar por placa (portal en vivo o registro importado)
// e importar el registro oficial de un estado.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { EntidadFederativa } from '../../../compartido/dominio/EntidadFederativa.js';
import { Placa } from '../../../compartido/dominio/Placa.js';
import { vigenteHoy } from '../../../compartido/dominio/VigenciaDiaria.js';
import { ConsultaPendiente } from '../dominio/ConsultaPendiente.js';
import { crearResultado } from '../dominio/resultado.js';
import { coberturaDeFuente } from '../dominio/cobertura.js';
import { normalizarFilaRegistro, resumirImportacion } from '../dominio/importacion.js';

/** @typedef {import('./puertos.js').FuenteMultas} FuenteMultas */
/** @typedef {import('./puertos.js').ImagenCaptcha} ImagenCaptcha */
/** @typedef {import('../dominio/resultado.js').DocumentoResultado} DocumentoResultado */

/**
 * @typedef {{ estatus: 'completada', desdeCache: boolean, resultado: Readonly<DocumentoResultado> }} Completada
 * @typedef {{ estatus: 'requiere_captcha', consultaId: string, captcha: ImagenCaptcha, expiraEnSegundos: number, error?: { codigo: string, mensaje: string } }} RequiereCaptcha
 */

const MAX_ERRORES_REPORTADOS = 100;

/**
 * @param {object} deps
 * @param {Record<string, FuenteMultas>} deps.fuentes  por clave ISO, p. ej. { CMX: portal, MOR: registro }
 * @param {import('./puertos.js').RepositorioConsultas} deps.repositorioConsultas
 * @param {import('./puertos.js').AlmacenPendientes} deps.pendientes
 * @param {import('./puertos.js').RepositorioRegistro | null} [deps.repositorioRegistro]
 * @param {() => string} deps.generarId
 * @param {number} deps.ttlSesionMs   vida de una consulta pendiente de CAPTCHA
 * @param {import('./puertos.js').ResolutorCaptcha | null} [deps.resolutorCaptcha]
 *   si existe, el operador teclea el CAPTCHA y la consulta se completa en la misma petición
 * @param {() => Date} [deps.ahora]
 */
export function crearCasosMultas({
  fuentes, repositorioConsultas, pendientes, repositorioRegistro = null, generarId, ttlSesionMs, resolutorCaptcha = null, ahora = () => new Date(),
}) {
  /** @param {unknown} estado */
  function fuenteDe(estado) {
    const entidad = EntidadFederativa.crear(estado ?? 'CMX');
    const fuente = fuentes[entidad.clave];
    if (!fuente) {
      throw new ErrorDominio('ESTADO_NO_SOPORTADO', `Todavía no se consultan multas de ${entidad.nombre}. Disponibles: ${Object.keys(fuentes).join(', ')}.`);
    }
    return { entidad, fuente };
  }

  /**
   * @param {{ entidad: EntidadFederativa, fuente: FuenteMultas, placa: Placa, usuario: string, datos: Omit<Parameters<typeof crearResultado>[0], 'entidad' | 'placa' | 'fuente' | 'consultadoEn'> }} p
   * @returns {Promise<Completada>}
   */
  async function completar({ entidad, fuente, placa, usuario, datos }) {
    const resultado = crearResultado({ entidad, placa, fuente: fuente.nombre, consultadoEn: ahora(), ...datos });
    await repositorioConsultas.guardar(resultado, usuario);
    return { estatus: 'completada', desdeCache: false, resultado };
  }

  /** @param {import('./puertos.js').FuenteRegistro} fuente @param {Placa} placa */
  async function datosDeRegistro(fuente, placa) {
    const r = await fuente.buscar(placa.valor);
    return { cobertura: coberturaDeFuente(r.estadoFuente), multas: r.multas, adicionales: { ultima_sincronizacion: r.ultimaSincronizacion } };
  }

  /** @param {import('./puertos.js').RespuestaPortal} r */
  const datosDePortal = (r) => ({ cobertura: /** @type {const} */ ('completa'), ...r });

  /** @param {ConsultaPendiente} p @param {ImagenCaptcha} captcha @returns {RequiereCaptcha} */
  const pedirCaptcha = (p, captcha) => ({
    estatus: 'requiere_captcha', consultaId: p.id, captcha, expiraEnSegundos: Math.floor(ttlSesionMs / 1000),
  });

  /**
   * Paso 2. Si el CAPTCHA no coincide, devuelve uno nuevo para el mismo id (hasta REINTENTOS_CAPTCHA).
   * @param {{ consultaId: string, captcha: unknown, usuario: string }} s
   * @returns {Promise<Completada | RequiereCaptcha>}
   */
  async function resolverCaptcha({ consultaId, captcha, usuario }) {
    const p = await pendientes.obtener(consultaId);
    if (!p || !p.perteneceA(usuario)) throw new ErrorDominio('CONSULTA_NO_ENCONTRADA', 'La consulta no existe o expiró. Inicia una nueva.');
    const texto = String(captcha ?? '').trim();
    if (!texto) throw new ErrorDominio('CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA en "captcha".');
    // Otra persona pudo completar la misma placa mientras esta resolvía su CAPTCHA: no se repite en el portal.
    const yaHoy = await repositorioConsultas.ultima(p.entidad, p.placa);
    if (yaHoy && vigenteHoy(yaHoy.consultado_en, ahora())) {
      await pendientes.eliminar(p.id);
      return { estatus: 'completada', desdeCache: true, resultado: yaHoy };
    }
    const fuente = /** @type {import('./puertos.js').FuenteInteractiva} */ (fuentes[p.entidad]);
    try {
      const datos = datosDePortal(await fuente.consultar(p.sesion, p.placa, texto));
      await pendientes.eliminar(p.id);
      return await completar({ entidad: EntidadFederativa.crear(p.entidad), fuente, placa: Placa.crear(p.placa), usuario, datos });
    } catch (e) {
      if (e instanceof ErrorDominio && (e.codigo === 'CAPTCHA_INCORRECTO' || e.codigo === 'SESION_EXPIRADA') && p.puedeReintentar()) {
        const { sesion, captcha: nuevo } = await fuente.iniciar();
        const siguiente = p.conNuevaSesion(sesion);
        await pendientes.guardar(siguiente);
        if (nuevo) return { ...pedirCaptcha(siguiente, nuevo), error: { codigo: e.codigo, mensaje: e.message } };
      }
      await pendientes.eliminar(p.id);
      throw e;
    }
  }

  /**
   * Con operador: le pide el texto de cada CAPTCHA (también los nuevos tras un error) hasta completar.
   * Si no contesta a tiempo, devuelve el CAPTCHA pendiente y el cliente puede seguir con el paso 2.
   * @param {RequiereCaptcha} r @param {{ entidad: string, placa: string, usuario: string }} c
   * @returns {Promise<Completada | RequiereCaptcha>}
   */
  async function resolverConOperador(r, { entidad, placa, usuario }) {
    /** @type {Completada | RequiereCaptcha} */
    let actual = r;
    while (actual.estatus === 'requiere_captcha' && resolutorCaptcha) {
      const texto = await resolutorCaptcha.pedirTexto({
        consultaId: actual.consultaId, entidad, placa, captcha: actual.captcha, expiraEnSegundos: actual.expiraEnSegundos, error: actual.error,
      });
      if (!texto) return actual;
      actual = await resolverCaptcha({ consultaId: actual.consultaId, captcha: texto, usuario });
    }
    return actual;
  }

  return {
    /** Estados con consulta de multas y el tipo de fuente de cada uno. */
    estadosDisponibles() {
      return Object.entries(fuentes).map(([clave, f]) => ({ entidad: EntidadFederativa.crear(clave), fuente: f.nombre, tipo: f.tipo }));
    },

    /**
     * Paso 1. Un registro importado responde de inmediato; un portal puede pedir CAPTCHA.
     * El portal se consulta como máximo una vez al día por placa: si ya hay un resultado de hoy (CDMX),
     * se devuelve ese a cualquier usuario, sin abrir sesión ni pedir CAPTCHA.
     * @param {{ estado?: unknown, placa: unknown, usuario: string }} s
     * @returns {Promise<Completada | RequiereCaptcha>}
     */
    async iniciarConsulta({ estado, placa: textoPlaca, usuario }) {
      const { entidad, fuente } = fuenteDe(estado);
      const placa = Placa.crear(textoPlaca);

      if (fuente.tipo === 'registro') {
        return completar({ entidad, fuente, placa, usuario, datos: await datosDeRegistro(fuente, placa) });
      }
      const previo = await repositorioConsultas.ultima(entidad.clave, placa.valor);
      if (previo && vigenteHoy(previo.consultado_en, ahora())) {
        return { estatus: 'completada', desdeCache: true, resultado: previo };
      }
      const { sesion, captcha } = await fuente.iniciar();
      if (!captcha) return completar({ entidad, fuente, placa, usuario, datos: datosDePortal(await fuente.consultar(sesion, placa.valor, null)) });
      const pendiente = new ConsultaPendiente({ id: generarId(), entidad: entidad.clave, placa: placa.valor, dueno: usuario, sesion });
      await pendientes.guardar(pendiente);
      const r = pedirCaptcha(pendiente, captcha);
      return resolutorCaptcha ? resolverConOperador(r, { entidad: entidad.clave, placa: placa.valor, usuario }) : r;
    },

    resolverCaptcha,

    /**
     * Último resultado sin CAPTCHA. Un registro importado se consulta al momento; un portal, desde el historial.
     * @param {{ estado?: unknown, placa: unknown, usuario: string }} s
     * @returns {Promise<Completada>}
     */
    async ultimoResultado({ estado, placa: textoPlaca, usuario }) {
      const { entidad, fuente } = fuenteDe(estado);
      const placa = Placa.crear(textoPlaca);
      if (fuente.tipo === 'registro') return completar({ entidad, fuente, placa, usuario, datos: await datosDeRegistro(fuente, placa) });
      const previo = await repositorioConsultas.ultima(entidad.clave, placa.valor);
      if (!previo) throw new ErrorDominio('SIN_CONSULTAS', 'No hay consultas guardadas para esta placa. Inicia una con POST /v1/multas/consultas.');
      return { estatus: 'completada', desdeCache: true, resultado: previo };
    },

    /**
     * Importa el registro oficial de un estado. Las filas inválidas se reportan y no detienen la importación.
     * @param {{ estado: unknown, filas: Iterable<Record<string, unknown>> }} s
     */
    async importarRegistro({ estado, filas }) {
      const { entidad, fuente } = fuenteDe(estado);
      if (fuente.tipo !== 'registro' || !repositorioRegistro) {
        throw new ErrorDominio('IMPORTACION_NO_SOPORTADA', `${entidad.nombre} se consulta en vivo; no recibe importaciones.`);
      }
      const id = await repositorioRegistro.iniciarImportacion(entidad.clave);
      let leidas = 0;
      let insertadas = 0;
      /** @type {{ fila: number, codigo: string, mensaje: string }[]} */
      const errores = [];
      try {
        for (const fila of filas) {
          leidas++;
          let normalizada;
          try {
            normalizada = normalizarFilaRegistro(fila);
          } catch (e) {
            if (!(e instanceof ErrorDominio)) throw e;
            errores.push({ fila: leidas, codigo: e.codigo, mensaje: e.message });
            continue;
          }
          await repositorioRegistro.guardarMulta(entidad.clave, normalizada);
          insertadas++;
        }
      } catch (e) {
        await repositorioRegistro.terminarImportacion(id, { estatus: 'fallida', leidas, insertadas, rechazadas: errores.length, errores: errores.slice(0, MAX_ERRORES_REPORTADOS) });
        throw e;
      }
      const { estatus, estadoFuente } = resumirImportacion({ leidas, insertadas, rechazadas: errores.length });
      const reportados = errores.slice(0, MAX_ERRORES_REPORTADOS);
      await repositorioRegistro.terminarImportacion(id, { estatus, leidas, insertadas, rechazadas: errores.length, errores: reportados });
      if (estadoFuente) await repositorioRegistro.actualizarEstadoFuente(entidad.clave, estadoFuente, ahora());
      return { importacionId: id, entidad, estatus, estadoFuente, leidas, insertadas, rechazadas: errores.length, errores: reportados };
    },
  };
}
