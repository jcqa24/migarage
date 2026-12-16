// Agregado: una consulta a un portal que espera el CAPTCHA que teclea la persona.
// Invariantes: solo la continúa quien la inició, y se permiten pocos reintentos de CAPTCHA.

export const REINTENTOS_CAPTCHA = 3;

export class ConsultaPendiente {
  /**
   * @param {object} d
   * @param {string} d.id
   * @param {string} d.entidad  clave ISO
   * @param {string} d.placa    Placa.valor
   * @param {string} d.dueno    identidad de quien la inició
   * @param {unknown} d.sesion  estado opaco de la sesión en el portal (cookies, CSRF…)
   * @param {number} [d.intentos]
   */
  constructor({ id, entidad, placa, dueno, sesion, intentos = 0 }) {
    this.id = id;
    this.entidad = entidad;
    this.placa = placa;
    this.dueno = dueno;
    this.sesion = sesion;
    this.intentos = intentos;
    Object.freeze(this);
  }

  /** @param {string} usuario */
  perteneceA(usuario) { return this.dueno === usuario; }

  puedeReintentar() { return this.intentos < REINTENTOS_CAPTCHA; }

  /** Nueva sesión del portal (con su CAPTCHA) para el mismo id. @param {unknown} sesion */
  conNuevaSesion(sesion) {
    return new ConsultaPendiente({ ...this, sesion, intentos: this.intentos + 1 });
  }
}
