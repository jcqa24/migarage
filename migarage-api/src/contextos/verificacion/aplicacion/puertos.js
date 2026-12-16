// Puertos del contexto de verificación: lo que la aplicación necesita del exterior.
// Son solo contratos (JSDoc); la infraestructura los implementa.

/** @typedef {import('../dominio/PeriodoVerificacion.js').PeriodoVerificacion} PeriodoVerificacion */

/**
 * Fuente de los calendarios oficiales (hoy un catálogo en memoria; mañana MySQL).
 * @typedef {object} RepositorioCalendarios
 * @property {() => Promise<string[]>} entidadesSoportadas
 *   claves ISO de los estados cuyo calendario se atiende, p. ej. ['CMX']
 * @property {(entidad: string, anio: number) => Promise<PeriodoVerificacion[]>} periodosDe
 *   periodos validados de un estado y año (puede ser una lista vacía)
 */

export {};
