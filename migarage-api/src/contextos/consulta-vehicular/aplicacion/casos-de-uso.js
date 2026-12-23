// Casos de uso de la consulta vehicular: una placa, todos los servicios en paralelo.
// Un servicio que falla no tumba la consulta: su sección queda como no_disponible.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { SolicitudConsulta } from '../dominio/SolicitudConsulta.js';
import { noDisponible, tenenciaDesdeMultas, estadoGeneral } from '../dominio/informe.js';

/** @typedef {import('../dominio/informe.js').ResultadoServicio} ResultadoServicio */

export const DIAS_CALENDARIO = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @type {import('./puertos.js').ConsultorRepuve} */
const REPUVE_SIN_PROVEEDOR = { disponible: () => false, consultar: async () => noDisponible('SIN_FUENTE', '') };

/** @returns {import('./puertos.js').AlmacenInformes} */
function almacenSimple() {
  const m = new Map();
  return {
    async guardar(id, v) { m.set(id, v); },
    async obtener(id) { return m.get(id) ?? null; },
    async eliminar(id) { m.delete(id); },
  };
}

/** consulta_id de unas multas pendientes de CAPTCHA. @param {ResultadoServicio} r */
const consultaIdDe = (r) => String(/** @type {Record<string, any>} */ (r.datos).consulta_id);

/**
 * @param {object} deps
 * @param {import('./puertos.js').ConsultorCirculacion} deps.circulacion
 * @param {import('./puertos.js').ConsultorMultas} deps.multas
 * @param {import('./puertos.js').ConsultorVerificacion} deps.verificacion
 * @param {import('./puertos.js').ConsultorRepuve} [deps.repuve]  por defecto, sin proveedor
 * @param {import('./puertos.js').AlmacenInformes} [deps.informes]  por defecto en memoria sin expiración (solo pruebas)
 * @param {() => Date} [deps.ahora]
 * @param {import('./puertos.js').Bitacora} [deps.bitacora]
 */
export function crearCasosConsultaVehicular({
  circulacion, multas, verificacion, repuve = REPUVE_SIN_PROVEEDOR, informes = almacenSimple(),
  ahora = () => new Date(), bitacora = { error: () => {} },
}) {
  /**
   * Los errores de negocio se informan tal cual; los inesperados se registran y no se exponen.
   * @template {ResultadoServicio} T
   * @param {string} servicio
   * @param {() => Promise<T>} fn
   * @returns {Promise<T | ResultadoServicio>}
   */
  async function protegido(servicio, fn) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ErrorDominio) return noDisponible(e.codigo, e.message);
      bitacora.error(`consulta vehicular: falló ${servicio}`, e);
      return noDisponible('ERROR_INTERNO', `No se pudo consultar ${servicio}.`);
    }
  }

  /**
   * @param {string} placa
   * @param {boolean} conRepuve  REPUVE solo cuenta para el estado general si hay proveedor
   * @param {import('./puertos.js').ServiciosSinMultas} otros
   * @param {import('./puertos.js').ResultadoMultas} resultadoMultas
   */
  function armarInforme(placa, conRepuve, otros, resultadoMultas) {
    const { circulacion: hoy, diasNoCircula: dias, verificacion: calendario, repuve: resultadoRepuve } = otros;
    return {
      placa,
      consultadoEn: ahora(),
      estadoGeneral: estadoGeneral([hoy, dias, resultadoMultas, calendario, ...(conRepuve ? [resultadoRepuve] : [])]),
      servicios: {
        circulacion: hoy,
        diasNoCircula: dias,
        multas: resultadoMultas,
        verificacion: calendario,
        tenencia: tenenciaDesdeMultas(resultadoMultas, resultadoMultas.tenencia ?? null),
        repuve: resultadoRepuve,
      },
    };
  }

  return {
    async estadosDisponibles() {
      return { verificacion: await verificacion.estados(), multas: multas.estados() };
    },

    /**
     * @param {Parameters<typeof SolicitudConsulta.crear>[0] & { usuario: string }} entrada
     * @throws {ErrorDominio} de validación de la solicitud, o ESTADO_NO_SOPORTADO si se pidió un estado de multas sin fuente
     */
    async consultarPlaca({ usuario, ...entrada }) {
      const s = SolicitudConsulta.crear(entrada);
      const consultarMultas = multas.soporta(s.estadoMultas);
      if (!consultarMultas && s.estadoMultasExplicito) {
        const disponibles = multas.estados().map((e) => e.clave).join(', ');
        throw new ErrorDominio('ESTADO_NO_SOPORTADO', `No hay consulta de multas para ${s.estadoMultas.nombre}. Disponibles: ${disponibles}.`);
      }

      // REPUVE solo cuenta para el estado general si hay proveedor: sin él, la sección es informativa.
      const conRepuve = repuve.disponible();
      const [hoy, dias, resultadoMultas, calendario, resultadoRepuve] = await Promise.all([
        protegido('circulación', () => circulacion.consultarHoy(s)),
        protegido('días sin circular', () => circulacion.diasNoCircula(s, DIAS_CALENDARIO)),
        consultarMultas
          ? protegido('multas', () => multas.iniciar({ entidad: s.estadoMultas, placa: s.placa.valor, usuario }))
          : Promise.resolve(noDisponible('ESTADO_NO_SOPORTADO', `No hay consulta de multas para ${s.estadoMultas.nombre}.`)),
        protegido('verificación', () => verificacion.consultar(s)),
        conRepuve
          ? protegido('REPUVE', () => repuve.consultar({ placa: s.placa.valor, usuario }))
          : Promise.resolve(noDisponible('SIN_FUENTE', 'La consulta REPUVE no está configurada.')),
      ]);
      const otros = { circulacion: hoy, diasNoCircula: dias, verificacion: calendario, repuve: resultadoRepuve };
      if (resultadoMultas.estado === 'requiere_captcha') {
        // Se guarda lo ya consultado para que el paso del CAPTCHA devuelva el informe completo sin repetirlo.
        await informes.guardar(consultaIdDe(resultadoMultas), { usuario, placa: s.placa.valor, conRepuve, otros });
      }
      return armarInforme(s.placa.valor, conRepuve, otros, resultadoMultas);
    },

    /**
     * Segundo paso de las multas iniciadas por la consulta vehicular: devuelve el informe completo
     * con las multas resueltas. Las demás secciones (incluido REPUVE) son las del primer paso.
     * Aquí los errores de multas sí se lanzan: quien llama necesita su código.
     * @param {{ consultaId: unknown, captcha: unknown, usuario: string }} d
     * @throws {ErrorDominio} CONSULTA_ID_INVALIDO | CAPTCHA_REQUERIDO | CONSULTA_NO_ENCONTRADA | los de multas
     */
    async resolverCaptchaMultas({ consultaId, captcha, usuario }) {
      const id = String(consultaId ?? '');
      if (!UUID.test(id)) throw new ErrorDominio('CONSULTA_ID_INVALIDO', 'El identificador de consulta no es válido.');
      if (!String(captcha ?? '').trim()) throw new ErrorDominio('CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA.');
      const previa = await informes.obtener(id);
      if (!previa || previa.usuario !== usuario) {
        throw new ErrorDominio('CONSULTA_NO_ENCONTRADA', 'La consulta vehicular no existe o expiró. Vuelve a consultar la placa.');
      }
      const resultadoMultas = await multas.resolverCaptcha({ consultaId: id, captcha, usuario });
      if (resultadoMultas.estado === 'requiere_captcha') await informes.guardar(consultaIdDe(resultadoMultas), previa);
      else await informes.eliminar(id);
      return armarInforme(previa.placa, previa.conRepuve, previa.otros, resultadoMultas);
    },
  };
}
