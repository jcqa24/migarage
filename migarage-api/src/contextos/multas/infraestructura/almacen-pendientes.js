// Adaptador en memoria del puerto AlmacenPendientes (consultas esperando CAPTCHA).
// Con una sola instancia basta; para varias, implementar el mismo contrato sobre Redis.
import { TtlStore } from '../../../compartido/infraestructura/ttl-store.js';

/**
 * @param {number} ttlMs vida de una consulta pendiente
 * @returns {import('../aplicacion/puertos.js').AlmacenPendientes}
 */
export function crearAlmacenPendientesMemoria(ttlMs) {
  const m = new TtlStore(ttlMs);
  return {
    async guardar(c) { m.set(c.id, c); },
    async obtener(id) { return m.get(id) ?? null; },
    async eliminar(id) { m.delete(id); },
  };
}
