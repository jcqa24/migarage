// Puertos del contexto REPUVE: lo que la aplicación necesita del exterior.
// Son solo contratos (JSDoc); la infraestructura los implementa.

/** @typedef {import('../dominio/CriterioBusqueda.js').CriterioBusqueda} CriterioBusqueda */
/** @typedef {import('../dominio/resultado.js').ResultadoRepuve} ResultadoRepuve */

/**
 * Servicio REPUVE con acceso autorizado (API de un proveedor con credenciales).
 * No automatiza el portal ciudadano ni resuelve su CAPTCHA.
 * @typedef {object} FuenteRepuve
 * @property {string} nombre  identifica al proveedor en el historial
 * @property {(criterio: CriterioBusqueda) => Promise<ResultadoRepuve>} consultar
 *   lanza ErrorDominio (REPUVE_NO_DISPONIBLE, TIEMPO_AGOTADO, RESPUESTA_NO_RECONOCIDA) si falla
 */

/**
 * Una consulta guardada, tal como la devuelve el repositorio.
 * @typedef {object} ConsultaRepuve
 * @property {number} id
 * @property {'placa'|'niv'|'nci'|'folio'} tipo
 * @property {string} valor
 * @property {'en_proceso'|'completada'|'no_encontrado'|'fallida'} estatus
 * @property {string | null} proveedor
 * @property {Record<string, unknown> | null} vehiculo
 * @property {Record<string, unknown>[]} alertas
 * @property {string | null} mensaje
 * @property {string | null} error  motivo cuando estatus = 'fallida'
 * @property {string} consultadoEn  ISO 8601 (UTC)
 * @property {string} actualizadoEn ISO 8601 (UTC)
 */

/**
 * Historial de consultas REPUVE (auditoría y costo por consulta).
 * @typedef {object} RepositorioRepuve
 * @property {(d: { criterio: CriterioBusqueda, proveedor: string, usuario: string, en: Date }) => Promise<number>} crear
 *   registra la consulta 'en_proceso' y devuelve su id
 * @property {(id: number, d: { estatus: 'completada'|'no_encontrado'|'fallida', vehiculo?: object | null,
 *   alertas?: object[], mensaje?: string | null, error?: string | null, respuestaOriginal?: unknown, en: Date }) => Promise<void>} finalizar
 * @property {(id: number) => Promise<ConsultaRepuve | null>} obtener
 * @property {(criterio: CriterioBusqueda, limite: number) => Promise<ConsultaRepuve[]>} historial
 *   más reciente primero
 */

export {};
