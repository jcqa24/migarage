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
 * REPUVE por placa (reporte de robo). Solo se consulta si hay proveedor autorizado configurado.
 * @typedef {object} ConsultorRepuve
 * @property {() => boolean} disponible
 * @property {(d: { placa: string, usuario: string }) => Promise<ResultadoServicio>} consultar
 */

/**
 * Secciones del informe que no dependen del CAPTCHA de multas.
 * @typedef {object} ServiciosSinMultas
 * @property {ResultadoServicio} circulacion
 * @property {ResultadoServicio} diasNoCircula
 * @property {ResultadoServicio} verificacion
 * @property {ResultadoServicio} repuve
 */

/**
 * Informes esperando el CAPTCHA de multas, por consulta_id de multas. Deben expirar con la sesión del CAPTCHA.
 * @typedef {{ usuario: string, placa: string, conRepuve: boolean, otros: ServiciosSinMultas }} InformePendiente
 * @typedef {object} AlmacenInformes
 * @property {(consultaId: string, informe: InformePendiente) => Promise<void>} guardar  (re)inicia su expiración
 * @property {(consultaId: string) => Promise<InformePendiente | null>} obtener
 * @property {(consultaId: string) => Promise<void>} eliminar
 */

/**
 * @typedef {object} Bitacora
 * @property {(mensaje: string, error: unknown) => void} error
 */

export {};
