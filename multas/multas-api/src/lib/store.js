// Almacén en memoria con TTL. Para producción con varias instancias, cambiar por Redis
// (ya lo usan en Gevhe Leads). La sesión del portal (cookies) sí debe vivir en el mismo
// proceso o serializarse; aquí se guarda el objeto tal cual.
export class TtlStore {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.m = new Map();
    setInterval(() => this.limpiar(), Math.min(ttlMs, 60_000)).unref();
  }
  set(k, v, ttlMs = this.ttlMs) {
    this.m.set(k, { v, exp: Date.now() + ttlMs });
  }
  get(k) {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (e.exp < Date.now()) {
      this.m.delete(k);
      return undefined;
    }
    return e.v;
  }
  delete(k) {
    this.m.delete(k);
  }
  limpiar() {
    const ahora = Date.now();
    for (const [k, e] of this.m) if (e.exp < ahora) this.m.delete(k);
  }
}
