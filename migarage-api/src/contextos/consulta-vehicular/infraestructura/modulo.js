// Ensambla la consulta vehicular sobre los módulos ya construidos de los otros contextos.
import { crearCasosConsultaVehicular } from '../aplicacion/casos-de-uso.js';
import { consultorCirculacion, consultorMultas, consultorVerificacion } from './consultores.js';
import { crearRutasConsultaVehicular } from './http/rutas.js';

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('../../circulacion/infraestructura/modulo.js').crearModuloCirculacion>} deps.circulacion
 * @param {ReturnType<typeof import('../../multas/infraestructura/modulo.js').crearModuloMultas>} deps.multas
 * @param {ReturnType<typeof import('../../verificacion/infraestructura/modulo.js').crearModuloVerificacion>} deps.verificacion
 */
export function crearModuloConsultaVehicular({ circulacion, multas, verificacion }) {
  const casos = crearCasosConsultaVehicular({
    circulacion: consultorCirculacion(circulacion.casos),
    multas: consultorMultas(multas.casos),
    verificacion: consultorVerificacion(verificacion.casos),
    bitacora: { error: (mensaje, e) => console.error(`[consulta-vehicular] ${mensaje}:`, e) },
  });
  return { casos, rutas: crearRutasConsultaVehicular(casos, { limiteConsultasMultas: multas.limiteConsultas }) };
}
