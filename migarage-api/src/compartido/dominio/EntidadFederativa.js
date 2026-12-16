import { ErrorDominio } from './ErrorDominio.js';

// Claves ISO 3166-2:MX de las 32 entidades federativas.
const CATALOGO = Object.freeze({
  AGU: 'Aguascalientes', BCN: 'Baja California', BCS: 'Baja California Sur', CAM: 'Campeche',
  CHP: 'Chiapas', CHH: 'Chihuahua', CMX: 'Ciudad de México', COA: 'Coahuila',
  COL: 'Colima', DUR: 'Durango', GUA: 'Guanajuato', GRO: 'Guerrero',
  HID: 'Hidalgo', JAL: 'Jalisco', MEX: 'Estado de México', MIC: 'Michoacán',
  MOR: 'Morelos', NAY: 'Nayarit', NLE: 'Nuevo León', OAX: 'Oaxaca',
  PUE: 'Puebla', QUE: 'Querétaro', ROO: 'Quintana Roo', SLP: 'San Luis Potosí',
  SIN: 'Sinaloa', SON: 'Sonora', TAB: 'Tabasco', TAM: 'Tamaulipas',
  TLA: 'Tlaxcala', VER: 'Veracruz', YUC: 'Yucatán', ZAC: 'Zacatecas',
});

// Nombres comunes que la app o versiones anteriores de la API ya enviaban.
const ALIAS = Object.freeze({ CDMX: 'CMX', EDOMEX: 'MEX' });

// Objeto de valor: entidad federativa identificada por su clave ISO de 3 letras.
// Que una entidad exista no significa que un contexto la soporte: eso lo decide cada contexto.
export class EntidadFederativa {
  /** @type {string} */ #clave;
  /** @type {string} */ #nombre;

  /** @param {string} clave clave ISO válida */
  constructor(clave) {
    this.#clave = clave;
    this.#nombre = CATALOGO[/** @type {keyof typeof CATALOGO} */ (clave)];
    Object.freeze(this);
  }

  /**
   * @param {unknown} texto clave ISO ("CMX") o alias ("cdmx", "edomex")
   * @returns {EntidadFederativa}
   * @throws {ErrorDominio} ESTADO_REQUERIDO | ESTADO_INVALIDO
   */
  static crear(texto) {
    const t = String(texto ?? '').trim().toUpperCase();
    if (!t) throw new ErrorDominio('ESTADO_REQUERIDO', 'Envía la clave del estado, p. ej. "CMX".');
    const clave = ALIAS[/** @type {keyof typeof ALIAS} */ (t)] ?? t;
    if (!Object.hasOwn(CATALOGO, clave)) throw new ErrorDominio('ESTADO_INVALIDO', `"${texto}" no es una clave de estado válida.`);
    return new EntidadFederativa(clave);
  }

  /** @returns {EntidadFederativa[]} */
  static todas() { return Object.keys(CATALOGO).map((c) => new EntidadFederativa(c)); }

  get clave() { return this.#clave; }
  get nombre() { return this.#nombre; }

  /** @param {EntidadFederativa} otra */
  equals(otra) { return otra instanceof EntidadFederativa && otra.clave === this.#clave; }

  toString() { return this.#clave; }
  toJSON() { return { clave: this.#clave, nombre: this.#nombre }; }
}
