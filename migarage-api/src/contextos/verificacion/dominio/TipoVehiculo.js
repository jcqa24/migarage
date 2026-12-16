import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';

/** @typedef {'particular' | 'transporte_publico' | 'carga'} ValorTipoVehiculo */

/** @type {readonly ValorTipoVehiculo[]} */
export const TIPOS_VEHICULO = Object.freeze(['particular', 'transporte_publico', 'carga']);

// Objeto de valor: el tipo de vehículo define qué calendario de verificación aplica.
export class TipoVehiculo {
  /** @type {ValorTipoVehiculo} */ #valor;

  /** @param {ValorTipoVehiculo} valor */
  constructor(valor) {
    this.#valor = valor;
    Object.freeze(this);
  }

  /**
   * @param {unknown} valor
   * @throws {ErrorDominio} TIPO_VEHICULO_REQUERIDO | TIPO_VEHICULO_INVALIDO
   */
  static crear(valor) {
    const texto = String(valor ?? '').trim().toLowerCase();
    if (!texto) throw new ErrorDominio('TIPO_VEHICULO_REQUERIDO', `Envía "tipo_vehiculo": ${TIPOS_VEHICULO.join(', ')}.`);
    if (!TIPOS_VEHICULO.includes(/** @type {ValorTipoVehiculo} */ (texto))) {
      throw new ErrorDominio('TIPO_VEHICULO_INVALIDO', `tipo_vehiculo debe ser ${TIPOS_VEHICULO.join(', ')}.`);
    }
    return new TipoVehiculo(/** @type {ValorTipoVehiculo} */ (texto));
  }

  get valor() { return this.#valor; }
  toString() { return this.#valor; }
  toJSON() { return this.#valor; }
}
