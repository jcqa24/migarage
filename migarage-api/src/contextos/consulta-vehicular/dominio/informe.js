// Informe de la consulta vehicular: cada servicio responde por separado y el informe dice
// cuánto de la consulta se pudo completar.

/** @typedef {'consultado' | 'requiere_captcha' | 'no_disponible'} EstadoServicio */

/**
 * Resultado de un servicio. `completo` dice si sus datos son definitivos: unas multas consultadas
 * con cobertura parcial no lo son, aunque la consulta haya funcionado.
 * @typedef {object} ResultadoServicio
 * @property {EstadoServicio} estado
 * @property {object} [datos]
 * @property {{ codigo: string, mensaje: string }} [error]
 * @property {boolean} completo
 */

/** @typedef {'completo' | 'parcial' | 'no_disponible'} EstadoGeneral */

/** @param {object} datos @param {{ completo?: boolean }} [opciones] @returns {ResultadoServicio} */
export const consultado = (datos, { completo = true } = {}) => ({ estado: 'consultado', datos, completo });

/** @param {object} datos @returns {ResultadoServicio} */
export const requiereCaptcha = (datos) => ({ estado: 'requiere_captcha', datos, completo: false });

/** @param {string} codigo @param {string} mensaje @returns {ResultadoServicio} */
export const noDisponible = (codigo, mensaje) => ({ estado: 'no_disponible', error: { codigo, mensaje }, completo: false });

/**
 * No hay fuente propia de tenencias: el dato solo existe si lo trae la consulta de multas (portal CDMX).
 * @param {ResultadoServicio} multas
 * @param {string | null} tenencia
 */
export function tenenciaDesdeMultas(multas, tenencia) {
  if (multas.estado === 'consultado' && tenencia) return { estado: 'incluida_en_multas', resultado: tenencia };
  return { estado: 'sin_fuente', mensaje: 'No hay una fuente independiente de tenencias; se muestra solo si la consulta de multas incluye el dato.' };
}

/**
 * Completo si todos los servicios terminaron con datos definitivos; no disponible si ninguno.
 * @param {ResultadoServicio[]} servicios
 * @returns {EstadoGeneral}
 */
export function estadoGeneral(servicios) {
  const completos = servicios.filter((s) => s.completo).length;
  if (completos === servicios.length) return 'completo';
  if (servicios.every((s) => s.estado === 'no_disponible')) return 'no_disponible';
  return 'parcial';
}
