// Casos de uso de la consulta vehicular: una placa, todos los servicios en paralelo.
// Un servicio que falla no tumba la consulta: su sección queda como no_disponible.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { SolicitudConsulta } from '../dominio/SolicitudConsulta.js';
import { noDisponible, tenenciaDesdeMultas, estadoGeneral } from '../dominio/informe.js';

/** @typedef {import('../dominio/informe.js').ResultadoServicio} ResultadoServicio */

export const DIAS_CALENDARIO = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {object} deps
 * @param {import('./puertos.js').ConsultorCirculacion} deps.circulacion
 * @param {import('./puertos.js').ConsultorMultas} deps.multas
 * @param {import('./puertos.js').ConsultorVerificacion} deps.verificacion
 * @param {() => Date} [deps.ahora]
 * @param {import('./puertos.js').Bitacora} [deps.bitacora]
 */
export function crearCasosConsultaVehicular({ circulacion, multas, verificacion, ahora = () => new Date(), bitacora = { error: () => {} } }) {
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

      const [hoy, dias, resultadoMultas, calendario] = await Promise.all([
        protegido('circulación', () => circulacion.consultarHoy(s)),
        protegido('días sin circular', () => circulacion.diasNoCircula(s, DIAS_CALENDARIO)),
        consultarMultas
          ? protegido('multas', () => multas.iniciar({ entidad: s.estadoMultas, placa: s.placa.valor, usuario }))
          : Promise.resolve(noDisponible('ESTADO_NO_SOPORTADO', `No hay consulta de multas para ${s.estadoMultas.nombre}.`)),
        protegido('verificación', () => verificacion.consultar(s)),
      ]);
      const tenencia = /** @type {import('./puertos.js').ResultadoMultas} */ (resultadoMultas).tenencia ?? null;

      return {
        placa: s.placa.valor,
        consultadoEn: ahora(),
        estadoGeneral: estadoGeneral([hoy, dias, resultadoMultas, calendario]),
        servicios: {
          circulacion: hoy,
          diasNoCircula: dias,
          multas: resultadoMultas,
          verificacion: calendario,
          tenencia: tenenciaDesdeMultas(resultadoMultas, tenencia),
        },
      };
    },

    /**
     * Segundo paso de las multas iniciadas por la consulta vehicular. Aquí los errores sí se lanzan:
     * es una sola operación y quien la llama necesita su código.
     * @param {{ consultaId: unknown, captcha: unknown, usuario: string }} d
     */
    async resolverCaptchaMultas({ consultaId, captcha, usuario }) {
      const id = String(consultaId ?? '');
      if (!UUID.test(id)) throw new ErrorDominio('CONSULTA_ID_INVALIDO', 'El identificador de consulta no es válido.');
      if (!String(captcha ?? '').trim()) throw new ErrorDominio('CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA.');
      return multas.resolverCaptcha({ consultaId: id, captcha, usuario });
    },
  };
}
