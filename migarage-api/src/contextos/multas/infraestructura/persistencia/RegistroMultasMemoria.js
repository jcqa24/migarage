// Adaptador en memoria del registro importado de multas (puerto RepositorioRegistro + lectura
// para FuenteRegistro). Mismo contrato que RegistroMultasMysql. Tests y demo.

/** @typedef {import('../../dominio/importacion.js').FilaRegistro} FilaRegistro */

/**
 * @param {{ fuentes?: { entidad: string, nombre: string, estado?: import('../../dominio/cobertura.js').EstadoFuenteRegistro }[] }} [datos]
 */
export function crearRegistroMultasMemoria({ fuentes = [{ entidad: 'MOR', nombre: 'Sistema estatal de infracciones de Morelos' }] } = {}) {
  const F = new Map(fuentes.map((f) => [f.entidad, { nombre: f.nombre, estado: f.estado ?? 'sin_configurar', ultimaSincronizacion: null }]));
  /** @type {Map<string, Map<string, FilaRegistro & { actualizadoEn: string }>>} */
  const M = new Map(fuentes.map((f) => [f.entidad, new Map()]));
  const importaciones = new Map();
  let siguiente = 1;

  /** @param {string} entidad */
  const fuente = (entidad) => {
    const f = F.get(entidad);
    if (!f) throw new Error(`No hay fuente de registro para ${entidad}.`);
    return f;
  };

  return {
    importaciones,

    // ----- RepositorioRegistro (escritura) -----
    async iniciarImportacion(entidad) {
      fuente(entidad);
      const id = String(siguiente++);
      importaciones.set(id, { entidad, estatus: 'en_curso', iniciadaEn: new Date().toISOString() });
      return id;
    },
    async guardarMulta(entidad, fila) {
      fuente(entidad);
      M.get(entidad).set(fila.idExterno, { ...fila, actualizadoEn: new Date().toISOString() });
    },
    async terminarImportacion(id, resumen) {
      importaciones.set(id, { ...importaciones.get(id), ...structuredClone(resumen), terminadaEn: new Date().toISOString() });
    },
    async actualizarEstadoFuente(entidad, estado, sincronizadoEn) {
      Object.assign(fuente(entidad), { estado, ultimaSincronizacion: sincronizadoEn.toISOString() });
    },

    // ----- Lectura para FuenteRegistro -----
    /** @param {string} entidad */
    async estadoFuente(entidad) {
      const f = F.get(entidad);
      return f ? { ...f } : null;
    },
    /** @param {string} entidad @param {string} placa */
    async buscarPorPlaca(entidad, placa) {
      return [...(M.get(entidad)?.values() ?? [])]
        .filter((m) => m.placa === placa)
        .sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))
        .map((m) => structuredClone(m));
    },
  };
}
