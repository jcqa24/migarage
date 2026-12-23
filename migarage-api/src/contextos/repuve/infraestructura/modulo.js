// Ensambla el contexto REPUVE: proveedor autorizado + persistencia -> casos de uso -> rutas.
import { crearCasosRepuve } from '../aplicacion/casos-de-uso.js';
import { crearFuenteRepuveHttp } from './externos/FuenteRepuveHttp.js';
import { crearRutasRepuve, crearLimiteRepuve } from './http/rutas.js';

/**
 * @param {object} deps
 * @param {import('../aplicacion/puertos.js').RepositorioRepuve} deps.repositorio
 * @param {import('../aplicacion/puertos.js').FuenteRepuve | null} [deps.fuente]
 *   por defecto el proveedor HTTP de REPUVE_API_URL / REPUVE_API_KEY; null si no están configurados
 * @param {number} [deps.consultasPorMinuto]  límite por usuario (cada consulta tiene costo)
 */
export function crearModuloRepuve({
  repositorio,
  fuente = crearFuenteRepuveHttp(),
  consultasPorMinuto = Number(process.env.REPUVE_CONSULTAS_POR_MIN ?? 5),
}) {
  if (!repositorio) throw new Error('crearModuloRepuve requiere repositorio.');
  const casos = crearCasosRepuve({ fuente, repositorio });
  return {
    casos,
    rutas: crearRutasRepuve(casos, { limiteConsultas: crearLimiteRepuve(consultasPorMinuto) }),
    salud: async () => ({ proveedor_configurado: casos.fuenteConfigurada() }),
  };
}
