import { ErrorDominio } from './ErrorDominio.js';

const FORMATO = /^[A-Z0-9]{5,8}$/;

// Objeto de valor: placa vehicular normalizada (mayúsculas, sin espacios ni guiones).
// Regla única: de 5 a 8 caracteres alfanuméricos con al menos un dígito.
export class Placa {
  /** @type {string} */
  #valor;

  /** @param {string} valor ya normalizado y validado */
  constructor(valor) {
    this.#valor = valor;
    Object.freeze(this);
  }

  /**
   * @param {unknown} texto lo que escribió la persona, p. ej. "abc-1234"
   * @returns {Placa}
   * @throws {ErrorDominio} PLACA_REQUERIDA | PLACA_INVALIDA
   */
  static crear(texto) {
    const valor = Placa.normalizar(texto);
    if (!valor) throw new ErrorDominio('PLACA_REQUERIDA', 'Envía "placa".');
    if (!FORMATO.test(valor) || !/\d/.test(valor)) {
      throw new ErrorDominio('PLACA_INVALIDA', 'La placa debe tener de 5 a 8 caracteres alfanuméricos e incluir un dígito.');
    }
    return new Placa(valor);
  }

  /** @param {unknown} texto */
  static normalizar(texto) {
    return String(texto ?? '').toUpperCase().replace(/[\s-]/g, '');
  }

  get valor() { return this.#valor; }

  /** Último dígito de la placa ("terminación"); define el engomado y el calendario. */
  get terminacion() { return /** @type {string} */ (this.#valor.match(/\d/g)?.at(-1)); }

  /** @param {Placa} otra */
  equals(otra) { return otra instanceof Placa && otra.valor === this.#valor; }

  toString() { return this.#valor; }
  toJSON() { return this.#valor; }
}
