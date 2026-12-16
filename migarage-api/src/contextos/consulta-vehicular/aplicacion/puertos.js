// Puertos de la consulta vehicular. Cada uno es la vista que este contexto necesita de otro;
// la infraestructura los implementa con los casos de uso de circulación, multas y verificación.
// Así este contexto no depende del modelo de los demás, solo de estos contratos.

/** @typedef {import('../dominio/SolicitudConsulta.js').SolicitudConsulta} SolicitudConsulta */
/** @typedef {import('../dominio/informe.js').ResultadoServicio} ResultadoServicio */
/** @typedef {import('../../../compartido/dominio/EntidadFederativa.js').EntidadFederativa} EntidadFederativa */

/**
 * @typedef {object} ConsultorCirculacion
 * @property {(s: SolicitudConsulta) => Promise<ResultadoServicio>} consultarHoy
 * @property {(s: SolicitudConsulta, dias: number) => Promise<ResultadoServicio>} diasNoCircula
 */

/**
 * Multas: `tenencia` viene aparte porque solo algunas fuentes la incluyen.
 * @typedef {ResultadoServicio & { tenencia?: string | null }} ResultadoMultas
 *
 * @typedef {object} ConsultorMultas
 * @property {() => Array<{ clave: string, nombre: string, fuente: string, tipo: string }>} estados
 * @property {(entidad: EntidadFederativa) => boolean} soporta
 * @property {(d: { entidad: EntidadFederativa, placa: string, usuario: string }) => Promise<ResultadoMultas>} iniciar
 * @property {(d: { consultaId: string, captcha: unknown, usuario: string }) => Promise<ResultadoMultas>} resolverCaptcha
 */

/**
 * @typedef {object} ConsultorVerificacion
 * @property {() => Promise<Array<{ clave: string, nombre: string }>>} estados
 * @property {(s: SolicitudConsulta) => Promise<ResultadoServicio>} consultar
 */

/**
 * @typedef {object} Bitacora
 * @property {(mensaje: string, error: unknown) => void} error
 */

export {};
