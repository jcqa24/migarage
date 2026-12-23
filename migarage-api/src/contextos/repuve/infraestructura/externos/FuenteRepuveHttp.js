// Adaptador del puerto FuenteRepuve: API HTTP de un proveedor REPUVE con acceso autorizado.
// IMPORTANTE: el contrato de abajo es un ejemplo interno (venía de multas-api), no la API oficial.
// Ajusta `interpretarRespuesta` a la documentación real del proveedor antes de usarlo en producción.
// No automatiza el portal ciudadano ni evade su CAPTCHA.
//
// Petición:  POST REPUVE_API_URL  { "tipo_busqueda": "placa", "valor": "ABC1234" }  + cabecera con la API key
// Respuesta: { "status": "completed" | "not_found", "vehicle": {...}, "alerts": [...], "message": "..." }
import { ErrorDominio } from '../../../../compartido/dominio/ErrorDominio.js';

/** @typedef {import('../../aplicacion/puertos.js').FuenteRepuve} FuenteRepuve */
/** @typedef {import('../../dominio/resultado.js').ResultadoRepuve} ResultadoRepuve */

const ESTATUS = { completed: 'completada', not_found: 'no_encontrado' };

/**
 * Traduce la respuesta del proveedor a nuestro idioma. Si el estatus no es explícito, es un error:
 * nunca se interpreta una respuesta desconocida como "sin reportes".
 * @param {unknown} d
 * @returns {ResultadoRepuve}
 */
export function interpretarRespuesta(d) {
  if (d == null || typeof d !== 'object' || Array.isArray(d)) {
    throw new ErrorDominio('RESPUESTA_NO_RECONOCIDA', 'El proveedor REPUVE devolvió una respuesta inválida.');
  }
  const datos = /** @type {Record<string, any>} */ (d);
  const estatus = Object.hasOwn(ESTATUS, datos.status) ? ESTATUS[/** @type {keyof typeof ESTATUS} */ (datos.status)] : null;
  if (!estatus) throw new ErrorDominio('RESPUESTA_NO_RECONOCIDA', 'La respuesta no coincide con el contrato del proveedor REPUVE.');
  return {
    estatus: /** @type {'completada'|'no_encontrado'} */ (estatus),
    vehiculo: estatus === 'completada' ? (datos.vehicle ?? null) : null,
    alertas: estatus === 'completada' && Array.isArray(datos.alerts) ? datos.alerts : [],
    mensaje: typeof datos.message === 'string' ? datos.message : null,
    respuestaOriginal: d,
  };
}

/**
 * @param {object} [opciones]
 * @param {string} [opciones.url]
 * @param {string} [opciones.apiKey]
 * @param {string} [opciones.encabezado]  nombre de la cabecera de la API key
 * @param {number} [opciones.timeoutMs]
 * @param {string} [opciones.nombre]      cómo aparece el proveedor en el historial
 * @param {typeof fetch} [opciones.fetchImpl]
 * @returns {FuenteRepuve | null} null si falta la URL o la API key (la consulta responde SIN_FUENTE)
 */
export function crearFuenteRepuveHttp({
  url = process.env.REPUVE_API_URL,
  apiKey = process.env.REPUVE_API_KEY,
  encabezado = process.env.REPUVE_API_KEY_HEADER || 'X-API-Key',
  timeoutMs = Number(process.env.REPUVE_API_TIMEOUT_MS ?? 20_000),
  nombre = process.env.REPUVE_PROVEEDOR || 'proveedor_repuve_autorizado',
  fetchImpl = fetch,
} = {}) {
  if (!url || !apiKey) return null;
  return {
    nombre,
    async consultar(criterio) {
      let r;
      try {
        r = await fetchImpl(url, {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'migarage-api', [encabezado]: apiKey },
          body: JSON.stringify({ tipo_busqueda: criterio.tipo, valor: criterio.valor }),
        });
      } catch (e) {
        if (e instanceof Error && e.name === 'TimeoutError') {
          throw new ErrorDominio('TIEMPO_AGOTADO', 'El proveedor REPUVE no respondió a tiempo.');
        }
        throw new ErrorDominio('REPUVE_NO_DISPONIBLE', 'No fue posible conectar con el proveedor REPUVE.');
      }
      if (!r.ok) throw new ErrorDominio('REPUVE_NO_DISPONIBLE', `El proveedor REPUVE respondió con estado ${r.status}.`);
      let datos;
      try {
        datos = await r.json();
      } catch {
        throw new ErrorDominio('RESPUESTA_NO_RECONOCIDA', 'El proveedor REPUVE no devolvió JSON.');
      }
      return interpretarRespuesta(datos);
    },
  };
}
