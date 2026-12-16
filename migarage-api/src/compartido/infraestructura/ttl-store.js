// Almacén en memoria con TTL. Con una sola instancia basta; para varias, implementar la
// misma interfaz (get/set/actualizar/delete) sobre Redis.
export class TtlStore {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.m = new Map();
    setInterval(() => this.limpiar(), Math.min(ttlMs, 60_000)).unref();
  }
  set(k, v, ttlMs = this.ttlMs) {
    this.m.set(k, { v, exp: Date.now() + ttlMs });
  }
  /** Cambia el valor sin mover la expiración. */
  actualizar(k, v) {
    const e = this.m.get(k);
    if (e) e.v = v;
    else this.set(k, v);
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
