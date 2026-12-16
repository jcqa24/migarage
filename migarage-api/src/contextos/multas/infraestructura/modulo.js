// Ensambla el contexto de multas: fuentes (portal CDMX, registro Morelos) -> casos de uso -> rutas.
import { randomUUID } from 'node:crypto';
import { crearCasosMultas } from '../aplicacion/casos-de-uso.js';
import { crearFuenteCdmx } from './externos/cdmx/FuenteCdmx.js';
import { crearFuenteRegistro } from './externos/FuenteRegistro.js';
import { conLimiteDeConcurrencia } from './externos/limite-portal.js';
import { crearAlmacenPendientesMemoria } from './almacen-pendientes.js';
import { crearRutasPublicas, crearRutasAdmin, crearLimiteConsultas } from './http/rutas.js';

/** @typedef {import('../aplicacion/puertos.js').FuenteMultas} FuenteMultas */

/**
 * @param {object} deps
 * @param {import('../aplicacion/puertos.js').RepositorioConsultas} deps.repositorioConsultas
 * @param {ReturnType<typeof import('./persistencia/RegistroMultasMemoria.js').crearRegistroMultasMemoria> | ReturnType<typeof import('./persistencia/RegistroMultasMysql.js').crearRegistroMultasMysql>} deps.registro
 *   registro importado (MySQL o memoria): escritura para importar y lectura para consultar
 * @param {Record<string, FuenteMultas>} [deps.fuentes] por clave ISO; por defecto CMX (portal) y MOR (registro)
 * @param {number} [deps.ttlSesionMs]
 * @param {number} [deps.ttlCacheMs]
 * @param {number} [deps.consultasPorMinuto]
 * @param {number} [deps.maxConcurrentes]
 * @param {string} [deps.limiteCsv]
 */
export function crearModuloMultas({
  repositorioConsultas,
  registro,
  fuentes,
  ttlSesionMs = Number(process.env.MULTAS_SESION_SEG ?? 240) * 1000,
  ttlCacheMs = Number(process.env.MULTAS_CACHE_MIN ?? 30) * 60_000,
  consultasPorMinuto = Number(process.env.MULTAS_CONSULTAS_POR_MIN ?? 5),
  maxConcurrentes = Number(process.env.MULTAS_MAX_CONCURRENTES ?? 3),
  limiteCsv = process.env.MULTAS_CSV_MAX ?? '10mb',
}) {
  if (!repositorioConsultas || !registro) throw new Error('crearModuloMultas requiere repositorioConsultas y registro.');
  const fuentesFinales = Object.fromEntries(Object.entries(fuentes ?? {
    CMX: crearFuenteCdmx(),
    MOR: crearFuenteRegistro({ registro, entidad: 'MOR', nombre: 'Sistema estatal de infracciones de Morelos' }),
  }).map(([clave, f]) => [clave, f.tipo === 'interactiva' ? conLimiteDeConcurrencia(f, maxConcurrentes) : f]));

  const casos = crearCasosMultas({
    fuentes: fuentesFinales,
    repositorioConsultas,
    pendientes: crearAlmacenPendientesMemoria(ttlSesionMs),
    repositorioRegistro: registro,
    generarId: randomUUID,
    ttlCacheMs,
    ttlSesionMs,
  });
  const limiteConsultas = crearLimiteConsultas(consultasPorMinuto);
  return {
    casos,
    limiteConsultas,
    rutasPublicas: crearRutasPublicas(casos, { limiteConsultas }),
    rutasAdmin: crearRutasAdmin(casos, { limiteCsv }),
    salud: async () => ({ fuentes: casos.estadosDisponibles().map((e) => ({ estado: e.entidad.clave, tipo: e.tipo })) }),
  };
}
