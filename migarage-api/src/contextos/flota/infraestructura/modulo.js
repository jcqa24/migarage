// Ensambla flota sobre los módulos ya construidos de circulación, multas, REPUVE y verificación.
import { crearCasosFlota } from '../aplicacion/casos-de-uso.js';
import { consultorMultas, consultorNoCircula, consultorRepuve, consultorVerificacion } from './consultores.js';
import { crearRutasAdmin, crearRutasPublicas } from './http/rutas.js';

/**
 * @param {object} deps
 * @param {import('../aplicacion/puertos.js').RepositorioFlota} deps.repositorio
 * @param {ReturnType<typeof import('../../circulacion/infraestructura/modulo.js').crearModuloCirculacion>} deps.circulacion
 * @param {ReturnType<typeof import('../../multas/infraestructura/modulo.js').crearModuloMultas>} deps.multas
 * @param {ReturnType<typeof import('../../repuve/infraestructura/modulo.js').crearModuloRepuve>} deps.repuve
 * @param {ReturnType<typeof import('../../verificacion/infraestructura/modulo.js').crearModuloVerificacion>} deps.verificacion
 */
export function crearModuloFlota({ repositorio, circulacion, multas, repuve, verificacion }) {
  const casos = crearCasosFlota({
    repositorio,
    circulacion: consultorNoCircula(circulacion.casos),
    multas: consultorMultas(multas.casos),
    repuve: consultorRepuve(repuve.casos),
    verificacion: consultorVerificacion(verificacion.casos),
    bitacora: { error: (mensaje, e) => console.error(`[flota] ${mensaje}:`, e) },
  });
  return { casos, rutasPublicas: crearRutasPublicas(casos), rutasAdmin: crearRutasAdmin(casos) };
}
