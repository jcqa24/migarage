// Ensambla notificaciones sobre los módulos ya construidos de flota y circulación.
import { crearCasosNotificaciones } from '../aplicacion/casos-de-uso.js';
import { consultorAutos } from './consultores.js';
import { crearRutasAdmin } from './http/rutas.js';

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('../../flota/infraestructura/modulo.js').crearModuloFlota>} deps.flota
 * @param {ReturnType<typeof import('../../circulacion/infraestructura/modulo.js').crearModuloCirculacion>} deps.circulacion
 * @param {import('../aplicacion/puertos.js').RepositorioTelefonos} deps.telefonos
 * @param {import('../aplicacion/puertos.js').RepositorioEnvios} deps.envios
 * @param {import('../aplicacion/puertos.js').EnviadorPush | null} deps.enviador
 * @param {() => Date} [deps.ahora]
 */
export function crearModuloNotificaciones({ flota, circulacion, telefonos, envios, enviador, ahora }) {
  const casos = crearCasosNotificaciones({
    autos: consultorAutos({ flota: flota.casos, circulacion: circulacion.casos }),
    telefonos, envios, enviador, ahora,
    bitacora: { error: (mensaje, e) => console.error(`[notificaciones] ${mensaje}:`, e) },
  });
  return { casos, rutasAdmin: crearRutasAdmin(casos) };
}
