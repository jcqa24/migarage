// Error de una regla de negocio. No sabe nada de HTTP: el adaptador de entrada
// decide el código de estado a partir de `codigo`.
export class ErrorDominio extends Error {
  /**
   * @param {string} codigo  identificador estable, p. ej. 'PLACA_INVALIDA'
   * @param {string} mensaje texto para la persona usuaria
   * @param {Record<string, unknown>} [detalle] datos adicionales para la respuesta
   */
  constructor(codigo, mensaje, detalle = undefined) {
    super(mensaje);
    this.name = 'ErrorDominio';
    this.codigo = codigo;
    this.detalle = detalle;
  }
}
