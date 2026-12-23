// Ensambla la consulta vehicular sobre los módulos ya construidos de los otros contextos.
import { crearCasosConsultaVehicular } from '../aplicacion/casos-de-uso.js';
import { consultorCirculacion, consultorMultas, consultorVerificacion, consultorRepuve, consultorMultasGuardadas, consultorRepuveGuardado } from './consultores.js';
import { crearRutasConsultaVehicular } from './http/rutas.js';
import { crearAlmacenInformesMemoria } from './almacen-informes.js';

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('../../circulacion/infraestructura/modulo.js').crearModuloCirculacion>} deps.circulacion
 * @param {ReturnType<typeof import('../../multas/infraestructura/modulo.js').crearModuloMultas>} deps.multas
 * @param {ReturnType<typeof import('../../verificacion/infraestructura/modulo.js').crearModuloVerificacion>} deps.verificacion
 * @param {ReturnType<typeof import('../../repuve/infraestructura/modulo.js').crearModuloRepuve>} [deps.repuve]
 * @param {ReturnType<typeof import('../../flota/infraestructura/modulo.js').crearModuloFlota>} [deps.flota]
 *   con flota, multas y REPUVE salen de la base de datos; sin ella, de las fuentes en vivo
 * @param {number} [deps.ttlInformesMs]  cuánto se guarda un informe esperando CAPTCHA: la sesión de multas + 1 min
 */
export function crearModuloConsultaVehicular({
  circulacion, multas, verificacion, repuve, flota,
  ttlInformesMs = Number(process.env.MULTAS_SESION_SEG ?? 240) * 1000 + 60_000,
}) {
  const casos = crearCasosConsultaVehicular({
    informes: crearAlmacenInformesMemoria(ttlInformesMs),
    circulacion: consultorCirculacion(circulacion.casos),
    multas: flota ? consultorMultasGuardadas(multas.casos, flota.casos) : consultorMultas(multas.casos),
    verificacion: consultorVerificacion(verificacion.casos),
    repuve: !repuve ? undefined : flota ? consultorRepuveGuardado(repuve.casos, flota.casos) : consultorRepuve(repuve.casos),
    bitacora: { error: (mensaje, e) => console.error(`[consulta-vehicular] ${mensaje}:`, e) },
  });
  // Leer la base no gasta consultas del portal: con flota basta el límite general.
  /** @type {import('express').RequestHandler} */
  const sinLimite = (_req, _res, next) => next();
  return { casos, rutas: crearRutasConsultaVehicular(casos, { limiteConsultasMultas: flota ? sinLimite : multas.limiteConsultas }) };
}
