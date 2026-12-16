// Adaptador de entrada programado: cada cierto tiempo ejecuta el caso de uso de sincronización.

/**
 * @param {object} p
 * @param {{ sincronizarContingencia: () => Promise<unknown>, tieneFuenteContingencia: () => boolean }} p.casos
 * @param {number} [p.intervaloMin]
 * @param {import('../aplicacion/puertos.js').Bitacora} [p.bitacora]
 */
export function iniciarMonitor({ casos, intervaloMin = Number(process.env.CONTINGENCIA_INTERVALO_MIN || 15), bitacora = console }) {
  if (!casos.tieneFuenteContingencia()) {
    bitacora.warn?.('[contingencia] CONTINGENCIA_URL no configurada: solo registro manual.');
    return { detener() {} };
  }
  const correr = () => casos.sincronizarContingencia().catch((e) => bitacora.error?.(`[contingencia] ${e.message}`));
  correr();
  const id = setInterval(correr, intervaloMin * 60_000);
  id.unref();
  return { detener: () => clearInterval(id) };
}
