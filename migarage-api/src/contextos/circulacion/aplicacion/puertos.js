// Puertos del contexto de circulación. Son solo contratos (JSDoc); la infraestructura los implementa.

/** @typedef {import('../dominio/reglas.js').Reglas} Reglas */
/** @typedef {import('../dominio/reglas.js').Contingencia} Contingencia */
/** @typedef {import('../dominio/reglas.js').Suspension} Suspension */

/**
 * Registro de un vehículo corregido a mano por un admin. Si existe, gana sobre lo que manda la app.
 * @typedef {{ placa: string, holograma: string, discapacidad: boolean }} RegistroVehiculo
 */

/**
 * Persistencia del contexto (MySQL o memoria). Las placas llegan ya normalizadas (Placa.valor).
 * @typedef {object} RepositorioCirculacion
 * @property {(placa: string) => Promise<RegistroVehiculo | null>} obtenerVehiculo
 * @property {(v: RegistroVehiculo) => Promise<RegistroVehiculo>} guardarVehiculo
 * @property {(placa: string) => Promise<boolean>} eliminarVehiculo
 * @property {(desde: string, hasta: string) => Promise<Contingencia[]>} contingenciasEntre
 * @property {(c: Contingencia, opciones?: { respetarManual?: boolean }) => Promise<boolean>} guardarContingencia
 *   con respetarManual=true no reemplaza una contingencia manual; devuelve false si no guardó
 * @property {(fecha: string, opciones?: { soloFuente?: string }) => Promise<boolean>} eliminarContingencia
 * @property {(desde: string, hasta: string) => Promise<Suspension[]>} suspensionesEntre
 * @property {(s: Suspension) => Promise<Suspension>} guardarSuspension
 * @property {(fecha: string) => Promise<boolean>} eliminarSuspension
 * @property {() => Promise<Reglas>} obtenerReglas
 * @property {(r: Reglas) => Promise<Reglas>} guardarReglas  reemplaza todas las reglas en una transacción
 */

/**
 * Fecha y hora actuales en CDMX.
 * @typedef {() => { fecha: string, hora: string }} Reloj
 */

/**
 * Lectura de un comunicado oficial de contingencia.
 * @typedef {{ estado: 'activa' | 'suspendida' | 'desconocido', fase?: string, paridad?: 'par' | 'impar' }} LecturaComunicado
 */

/**
 * Fuente automática de contingencias (página pública de la CAMe/SEDEMA).
 * @typedef {{ url: string, leer: () => Promise<LecturaComunicado> }} FuenteContingencia
 */

/**
 * @typedef {{ info?: (m: string) => void, warn?: (m: string) => void, error?: (m: string) => void }} Bitacora
 */

export {};
