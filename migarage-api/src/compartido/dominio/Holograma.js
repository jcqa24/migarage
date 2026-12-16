import { ErrorDominio } from './ErrorDominio.js';

/** @typedef {'00' | '0' | '1' | '2' | 'exento'} ValorHolograma */

/** @type {readonly ValorHolograma[]} */
export const VALORES_HOLOGRAMA = Object.freeze(['00', '0', '1', '2', 'exento']);

// Objeto de valor: holograma de verificación del vehículo.
export class Holograma {
  /** @type {ValorHolograma} */
  #valor;

  /** @param {ValorHolograma} valor */
  constructor(valor) {
    this.#valor = valor;
    Object.freeze(this);
  }

  /**
   * @param {unknown} valor
   * @returns {Holograma}
   * @throws {ErrorDominio} HOLOGRAMA_REQUERIDO | HOLOGRAMA_INVALIDO
   */
  static crear(valor) {
    const texto = String(valor ?? '').trim().toLowerCase();
    if (!texto) throw new ErrorDominio('HOLOGRAMA_REQUERIDO', `Envía "holograma": ${VALORES_HOLOGRAMA.map((v) => `"${v}"`).join(' | ')}.`);
    if (!VALORES_HOLOGRAMA.includes(/** @type {ValorHolograma} */ (texto))) {
      throw new ErrorDominio('HOLOGRAMA_INVALIDO', `Holograma inválido. Valores: ${VALORES_HOLOGRAMA.join(', ')}.`);
    }
    return new Holograma(/** @type {ValorHolograma} */ (texto));
  }

  get valor() { return this.#valor; }
  get esExento() { return this.#valor === 'exento'; }

  /** @param {Holograma} otro */
  equals(otro) { return otro instanceof Holograma && otro.valor === this.#valor; }

  toString() { return this.#valor; }
  toJSON() { return this.#valor; }
}
