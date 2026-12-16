// Resultado de una consulta de multas. Su documento (forma pública) es lo que recibe la app
// y lo que se guarda en el historial, igual para todas las fuentes.
import { Multa } from './Multa.js';
import { mensajeCobertura } from './cobertura.js';

/** @typedef {import('./Multa.js').DatosMulta} DatosMulta */
/** @typedef {import('./cobertura.js').Cobertura} Cobertura */
/** @typedef {import('../../../compartido/dominio/EntidadFederativa.js').EntidadFederativa} EntidadFederativa */
/** @typedef {import('../../../compartido/dominio/Placa.js').Placa} Placa */

/**
 * @typedef {object} DocumentoResultado
 * @property {string} estado        clave ISO, p. ej. 'CMX'
 * @property {string} placa
 * @property {string} fuente
 * @property {string} consultado_en ISO 8601 UTC
 * @property {Cobertura} cobertura
 * @property {string | null} mensaje_cobertura
 * @property {number} total_multas
 * @property {number} monto_total
 * @property {object[]} multas
 */

/** @param {number} n */
const redondear = (n) => Math.round(n * 100) / 100;

/**
 * @param {object} p
 * @param {EntidadFederativa} p.entidad
 * @param {Placa} p.placa
 * @param {string} p.fuente           nombre de la fuente
 * @param {Date} p.consultadoEn
 * @param {Cobertura} p.cobertura
 * @param {DatosMulta[]} p.multas
 * @param {number | null} [p.totalMultas] cuando la fuente publica su propio conteo (p. ej. multas no pagadas)
 * @param {number | null} [p.montoTotal]
 * @param {Record<string, unknown>} [p.adicionales] datos propios de la fuente (tenencia, fotocívicas…)
 * @returns {Readonly<DocumentoResultado>}
 */
export function crearResultado({ entidad, placa, fuente, consultadoEn, cobertura, multas, totalMultas = null, montoTotal = null, adicionales = {} }) {
  const lista = multas.map((m) => new Multa(m));
  const total = totalMultas ?? lista.length;
  return Object.freeze({
    ...adicionales,
    estado: entidad.clave,
    placa: placa.valor,
    fuente,
    consultado_en: consultadoEn.toISOString(),
    cobertura,
    mensaje_cobertura: mensajeCobertura(cobertura, total),
    total_multas: total,
    monto_total: montoTotal ?? redondear(lista.reduce((s, m) => s + (m.montoNumero ?? 0), 0)),
    multas: lista.map((m) => m.toJSON()),
  });
}
