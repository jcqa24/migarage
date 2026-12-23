// Adaptador en memoria del puerto RepositorioRepuve: mismo contrato que el de MySQL. Tests y demo.

/** @returns {import('../../aplicacion/puertos.js').RepositorioRepuve & { filas: object[] }} */
export function crearRepositorioRepuveMemoria() {
  /** @type {Map<number, any>} */
  const filas = new Map();
  let siguiente = 1;

  /** @returns {import('../../aplicacion/puertos.js').ConsultaRepuve} */
  const publica = (f) => {
    const { usuario: _u, respuestaOriginal: _r, ...resto } = structuredClone(f);
    return resto;
  };

  return {
    async crear({ criterio, proveedor, usuario, en }) {
      const id = siguiente++;
      filas.set(id, {
        id, tipo: criterio.tipo, valor: criterio.valor, estatus: 'en_proceso', proveedor, usuario,
        vehiculo: null, alertas: [], mensaje: null, error: null, respuestaOriginal: null,
        consultadoEn: en.toISOString(), actualizadoEn: en.toISOString(),
      });
      return id;
    },

    async finalizar(id, d) {
      const f = filas.get(id);
      if (!f) return;
      Object.assign(f, {
        estatus: d.estatus, vehiculo: d.vehiculo ?? null, alertas: d.alertas ?? [], mensaje: d.mensaje ?? null,
        error: d.error ?? null, respuestaOriginal: d.respuestaOriginal ?? null, actualizadoEn: d.en.toISOString(),
      });
    },

    async obtener(id) {
      const f = filas.get(id);
      return f ? publica(f) : null;
    },

    async historial(criterio, limite) {
      return [...filas.values()]
        .filter((f) => f.tipo === criterio.tipo && f.valor === criterio.valor)
        .sort((a, b) => b.consultadoEn.localeCompare(a.consultadoEn) || b.id - a.id)
        .slice(0, limite)
        .map(publica);
    },

    get filas() { return [...filas.values()]; },
  };
}
