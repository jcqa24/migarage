// Ensambla el contexto de circulación: adaptadores -> casos de uso -> rutas.
import { crearCasosCirculacion } from '../aplicacion/casos-de-uso.js';
import { ahoraCdmx } from './externos/reloj-cdmx.js';
import { crearRutasPublicas, crearRutasAdmin } from './http/rutas.js';

/**
 * @param {object} deps
 * @param {import('../aplicacion/puertos.js').RepositorioCirculacion} deps.repositorio  MySQL o memoria
 * @param {import('../aplicacion/puertos.js').FuenteContingencia | null} [deps.fuenteContingencia]
 * @param {import('../aplicacion/puertos.js').Reloj} [deps.reloj]  inyectable para pruebas
 * @param {number} [deps.ttlReglasMs]
 */
export function crearModuloCirculacion({
  repositorio,
  fuenteContingencia = null,
  reloj = () => ahoraCdmx(),
  ttlReglasMs = Number(process.env.REGLAS_TTL_SEG ?? 60) * 1000,
}) {
  if (!repositorio) throw new Error('crearModuloCirculacion requiere un repositorio.');
  const casos = crearCasosCirculacion({ repositorio, reloj, fuenteContingencia, ttlReglasMs });
  return {
    casos,
    rutasPublicas: crearRutasPublicas(casos),
    rutasAdmin: crearRutasAdmin(casos),
    salud: async () => casos.estado(),
  };
}
