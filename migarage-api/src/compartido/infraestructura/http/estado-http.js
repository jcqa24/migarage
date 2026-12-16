// Traduce el código de un ErrorDominio a un estado HTTP. El dominio no conoce HTTP:
// esta tabla es la única que decide cómo se ve cada error de negocio en la API.

const ESTADOS = {
  ESTADO_NO_SOPORTADO: 400,
  HOLOGRAMA_REQUERIDO: 422,
  SIN_FUENTE: 409, // la operación necesita una fuente externa que no está configurada
  PERIODO_INVALIDO: 500, // dato mal cargado en el catálogo: es un error nuestro, no de quien consulta
};

/** @param {string} codigo */
export function estadoHttpDe(codigo) {
  if (Object.hasOwn(ESTADOS, codigo)) return ESTADOS[/** @type {keyof typeof ESTADOS} */ (codigo)];
  if (/_NO_ENCONTRAD[AO]$/.test(codigo)) return 404;
  return 400;
}
