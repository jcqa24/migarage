import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';

/** @typedef {'estatal' | 'municipal' | 'federal' | 'desconocida'} TipoAutoridad */
/** @type {readonly TipoAutoridad[]} */
export const TIPOS_AUTORIDAD = Object.freeze(['estatal', 'municipal', 'federal', 'desconocida']);

/**
 * @typedef {object} DatosMulta  lo que entrega cualquier fuente (portal o registro importado)
 * @property {string | null} [folio]
 * @property {string | null} [fecha]       tal como la publica la fuente
 * @property {string | null} [motivo]
 * @property {number | null} [montoNumero] en pesos
 * @property {string | null} [montoTexto]  tal como lo publica la fuente, p. ej. "$2,262.80"
 * @property {string | null} [estatus]
 * @property {string | null} [autoridad]
 * @property {TipoAutoridad} [autoridadTipo]
 * @property {string | null} [municipio]
 * @property {Record<string, unknown>} [adicionales] campos propios de la fuente (fundamento, sanción…)
 */

// Entidad: una multa de tránsito, venga de un portal en vivo o de un registro importado.
export class Multa {
  /** @param {DatosMulta} d */
  constructor(d) {
    if (d.montoNumero != null && (!Number.isFinite(d.montoNumero) || d.montoNumero < 0)) {
      throw new ErrorDominio('MULTA_INVALIDA', 'El monto de una multa debe ser un número no negativo.');
    }
    const tipo = d.autoridadTipo ?? 'desconocida';
    if (!TIPOS_AUTORIDAD.includes(tipo)) throw new ErrorDominio('MULTA_INVALIDA', `Tipo de autoridad inválido: ${tipo}.`);
    this.folio = d.folio ?? null;
    this.fecha = d.fecha ?? null;
    this.motivo = d.motivo ?? null;
    this.montoNumero = d.montoNumero ?? null;
    this.montoTexto = d.montoTexto ?? null;
    this.estatus = d.estatus ?? null;
    this.autoridad = d.autoridad ?? null;
    this.autoridadTipo = tipo;
    this.municipio = d.municipio ?? null;
    this.adicionales = Object.freeze({ ...(d.adicionales ?? {}) });
    Object.freeze(this);
  }

  /** Forma pública (la que ve la app y la que se guarda en el historial). */
  toJSON() {
    return {
      ...this.adicionales,
      folio: this.folio,
      fecha: this.fecha,
      motivo: this.motivo,
      monto: this.montoTexto,
      monto_numero: this.montoNumero,
      estatus: this.estatus,
      autoridad: this.autoridad,
      autoridad_tipo: this.autoridadTipo,
      municipio: this.municipio,
    };
  }
}
