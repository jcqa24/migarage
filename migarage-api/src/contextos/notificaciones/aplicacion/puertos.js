// Puertos del contexto notificaciones. Son solo contratos (JSDoc); la infraestructura los implementa.

/** @typedef {import('../dominio/AvisoCirculacion.js').CirculacionDelDia} CirculacionDelDia */
/** @typedef {import('../dominio/AvisoCirculacion.js').Aviso} Aviso */

/**
 * @typedef {object} ConsultorAutos
 * @property {() => Promise<Array<{ clienteId: string, placa: string, holograma: string, discapacidad: boolean }>>} registrados  sin motos
 * @property {(a: { placa: string, holograma: string, discapacidad: boolean }, fecha: string) => Promise<CirculacionDelDia>} circulacion
 */

/**
 * @typedef {object} RepositorioTelefonos
 * @property {(clienteIds: string[]) => Promise<Map<string, string[]>>} de  tokens de push por cliente, sin repetidos
 */

/**
 * @typedef {{ clienteId: string, tipo: string, fecha: string }} ClaveEnvio
 * @typedef {object} RepositorioEnvios
 * @property {(k: ClaveEnvio, aviso: Aviso, en: Date) => Promise<boolean>} reservar  atómico; false si ya se envió ese tipo ese día
 * @property {(k: ClaveEnvio) => Promise<void>} liberar  para poder reintentar un envío que no llegó a nadie
 */

/**
 * @typedef {object} EnviadorPush
 * @property {() => Promise<void>} preparar  comprueba el acceso; lanza si no se podrá enviar nada
 * @property {(token: string, aviso: Aviso, datos: Record<string, string>) => Promise<'enviado' | 'telefono_inexistente'>} enviar
 */

/** @typedef {{ error: (mensaje: string, e: unknown) => void }} Bitacora */

export {};
