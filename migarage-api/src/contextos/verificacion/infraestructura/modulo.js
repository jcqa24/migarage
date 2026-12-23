// Ensambla el contexto de verificación: conecta el adaptador de persistencia con los casos de uso
// y estos con el adaptador HTTP. Es el único lugar que conoce las implementaciones concretas.
import { crearCasosVerificacion } from '../aplicacion/casos-de-uso.js';
import { RepositorioCalendariosMemoria } from './persistencia/RepositorioCalendariosMemoria.js';
import { crearRutasVerificacion } from './http/rutas.js';

/**
 * @param {object} [deps]
 * @param {import('../aplicacion/puertos.js').RepositorioCalendarios} [deps.repositorio]
 * @param {number} [deps.anio] año del calendario que se consulta. Se sirve 2026 mientras no se publique
 *   el programa 2027; para cambiarlo sin tocar código: VERIFICACION_ANIO=2027
 */
export function crearModuloVerificacion({
  repositorio = new RepositorioCalendariosMemoria(),
  anio = Number(process.env.VERIFICACION_ANIO ?? 2026),
} = {}) {
  const casos = crearCasosVerificacion({ repositorio, anio });
  return { casos, rutas: crearRutasVerificacion(casos) };
}
