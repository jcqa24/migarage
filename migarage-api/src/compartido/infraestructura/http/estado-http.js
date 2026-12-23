// Traduce el código de un ErrorDominio a un estado HTTP. El dominio no conoce HTTP:
// esta tabla es la única que decide cómo se ve cada error de negocio en la API.

const ESTADOS = {
  ESTADO_NO_SOPORTADO: 400,
  HOLOGRAMA_REQUERIDO: 422,
  SIN_FUENTE: 409, // la operación necesita una fuente externa que no está configurada
  PUSH_DESACTIVADO: 409,
  SIN_CONSULTAS: 404,
  // multas: el portal rechazó lo que envió la persona
  CAPTCHA_INCORRECTO: 422,
  SESION_EXPIRADA: 422,
  PLACA_RECHAZADA: 422,
  // multas: el portal oficial falló o cambió
  PORTAL_NO_DISPONIBLE: 502,
  RESPUESTA_NO_RECONOCIDA: 502,
  FORMULARIO_NO_ENCONTRADO: 502,
  TIEMPO_AGOTADO: 504,
  // repuve: el proveedor autorizado falló
  REPUVE_NO_DISPONIBLE: 502,
  // datos mal cargados en un catálogo o una fuente: es un error nuestro, no de quien consulta
  PERIODO_INVALIDO: 500,
  MULTA_INVALIDA: 500,
};

/** @param {string} codigo */
export function estadoHttpDe(codigo) {
  if (Object.hasOwn(ESTADOS, codigo)) return ESTADOS[/** @type {keyof typeof ESTADOS} */ (codigo)];
  if (/_NO_ENCONTRAD[AO]$/.test(codigo)) return 404;
  return 400;
}
