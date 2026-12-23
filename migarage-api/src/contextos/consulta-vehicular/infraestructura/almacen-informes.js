// Adaptador en memoria del puerto AlmacenInformes (informes esperando el CAPTCHA de multas).
// Con una sola instancia basta; para varias, implementar el mismo contrato sobre Redis.
import { TtlStore } from '../../../compartido/infraestructura/ttl-store.js';

/**
 * @param {number} ttlMs  igual o un poco mayor que la sesión del CAPTCHA de multas
 * @returns {import('../aplicacion/puertos.js').AlmacenInformes}
 */
export function crearAlmacenInformesMemoria(ttlMs) {
  const m = new TtlStore(ttlMs);
  return {
    async guardar(id, informe) { m.set(id, informe); },
    async obtener(id) { return m.get(id) ?? null; },
    async eliminar(id) { m.delete(id); },
  };
}
