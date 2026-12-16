// Reglas de negocio de las contingencias ambientales que no dependen de las reglas del programa.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { VALORES_HOLOGRAMA } from '../../../compartido/dominio/Holograma.js';
import { sumarDias, minutosDelDia } from './fechas.js';

/** @typedef {import('./reglas.js').Restriccion} Restriccion */

/**
 * Fecha a la que aplica un comunicado de la CAMe: el día siguiente, salvo de madrugada (antes de 05:00).
 * @param {{ fecha: string, hora: string }} ahora
 */
export function fechaObjetivo({ fecha, hora }) {
  return minutosDelDia(hora) < 5 * 60 ? fecha : sumarDias(fecha, 1);
}

/**
 * @param {unknown} t
 * @returns {number[]} dígitos 0-9 sin repetir
 * @throws {ErrorDominio} TERMINACIONES_INVALIDAS
 */
export function normalizarTerminaciones(t) {
  if (!Array.isArray(t) || !t.every((x) => Number.isInteger(x) && x >= 0 && x <= 9)) {
    throw new ErrorDominio('TERMINACIONES_INVALIDAS', 'Las terminaciones deben ser un arreglo de dígitos 0-9.');
  }
  return [...new Set(/** @type {number[]} */ (t))];
}

/**
 * Restricciones explícitas de una contingencia (cuando el comunicado no sigue las reglas de su fase).
 * @param {unknown} rs
 * @returns {Restriccion[]}
 * @throws {ErrorDominio} RESTRICCIONES_INVALIDAS | TERMINACIONES_INVALIDAS
 */
export function normalizarRestricciones(rs) {
  if (!Array.isArray(rs) || rs.length === 0) throw new ErrorDominio('RESTRICCIONES_INVALIDAS', '"restricciones" debe ser un arreglo no vacío.');
  return rs.map((r) => {
    if (!Array.isArray(r?.hologramas) || !r.hologramas.length || !r.hologramas.every((/** @type {any} */ h) => VALORES_HOLOGRAMA.includes(h))) {
      throw new ErrorDominio('RESTRICCIONES_INVALIDAS', `Cada restricción necesita "hologramas" válidos (${VALORES_HOLOGRAMA.join(', ')}).`);
    }
    /** @type {Restriccion} */
    const out = { hologramas: [...r.hologramas] };
    if (r.terminaciones !== undefined) out.terminaciones = normalizarTerminaciones(r.terminaciones);
    return out;
  });
}
