import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';

/** Ciclo de vida de una consulta REPUVE guardada. */
export const ESTATUS_CONSULTA = Object.freeze(['en_proceso', 'completada', 'no_encontrado', 'fallida']);

/**
 * Lo que respondió el proveedor, ya traducido a nuestro idioma.
 * @typedef {object} ResultadoRepuve
 * @property {'completada'|'no_encontrado'} estatus  solo si el proveedor lo confirma explícitamente
 * @property {Record<string, unknown> | null} vehiculo  datos del vehículo; null si no se encontró
 * @property {Record<string, unknown>[]} alertas  reportes (p. ej. robo); lista vacía si no hay
 * @property {string | null} mensaje
 * @property {unknown} [respuestaOriginal]  respuesta cruda, solo para auditoría (no se expone)
 */

const esObjeto = (x) => x != null && typeof x === 'object' && !Array.isArray(x);

/**
 * Garantiza las reglas de un resultado antes de guardarlo. Nunca se da por "limpio" un vehículo
 * si el proveedor no confirmó el estatus: un resultado ambiguo es un error, no una lista vacía.
 * @param {unknown} r
 * @returns {ResultadoRepuve}
 * @throws {ErrorDominio} RESPUESTA_NO_RECONOCIDA
 */
export function validarResultado(r) {
  const noReconocida = (motivo) => new ErrorDominio('RESPUESTA_NO_RECONOCIDA', `La respuesta del proveedor REPUVE no es válida: ${motivo}.`);
  if (!esObjeto(r)) throw noReconocida('no es un objeto');
  const { estatus, vehiculo = null, alertas = [], mensaje = null, respuestaOriginal } = /** @type {Record<string, any>} */ (r);
  if (estatus !== 'completada' && estatus !== 'no_encontrado') throw noReconocida('estatus no confirmado');
  if (vehiculo !== null && !esObjeto(vehiculo)) throw noReconocida('vehículo con formato inesperado');
  if (!Array.isArray(alertas) || !alertas.every(esObjeto)) throw noReconocida('alertas con formato inesperado');
  if (mensaje !== null && typeof mensaje !== 'string') throw noReconocida('mensaje con formato inesperado');
  if (estatus === 'no_encontrado' && (vehiculo !== null || alertas.length)) throw noReconocida('"no encontrado" con datos de vehículo');
  return { estatus, vehiculo, alertas, mensaje: mensaje?.slice(0, 500) ?? null, respuestaOriginal };
}
