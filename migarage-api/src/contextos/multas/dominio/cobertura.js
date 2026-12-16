// Cobertura: qué tanto se puede confiar en que una consulta muestra TODAS las multas de la placa.
// Regla central: si la cobertura no es completa, nunca se afirma "sin multas".

/** @typedef {'completa' | 'parcial' | 'no_disponible'} Cobertura */
/** @typedef {'sin_configurar' | 'disponible' | 'parcial' | 'error'} EstadoFuenteRegistro */

/** @type {readonly EstadoFuenteRegistro[]} */
export const ESTADOS_FUENTE_REGISTRO = Object.freeze(['sin_configurar', 'disponible', 'parcial', 'error']);

/**
 * Cobertura de una fuente de registro según su última importación.
 * @param {EstadoFuenteRegistro | null | undefined} estado
 * @returns {Cobertura}
 */
export function coberturaDeFuente(estado) {
  if (estado === 'disponible') return 'completa';
  if (estado === 'parcial') return 'parcial';
  return 'no_disponible';
}

/**
 * @param {Cobertura} cobertura
 * @param {number} totalMultas
 * @returns {string | null}
 */
export function mensajeCobertura(cobertura, totalMultas) {
  if (cobertura === 'completa') return null;
  if (totalMultas > 0) return 'La fuente no tiene una sincronización completa validada: puede haber más multas que las mostradas.';
  return 'La fuente no tiene una sincronización completa validada. No se puede confirmar la ausencia de multas.';
}
