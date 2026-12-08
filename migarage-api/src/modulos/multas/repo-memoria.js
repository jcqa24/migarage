// Repositorio en memoria del módulo multas: mismo contrato que el de MySQL. Tests y desarrollo.
export function crearRepoMultasMemoria() {
  const ultimas = new Map();
  const historial = [];
  return {
    /** Guarda un resultado completo; `usuario` identifica a quien consultó (auditoría). */
    async guardar(res, usuario) {
      const r = structuredClone(res);
      historial.push({ ...r, usuario });
      ultimas.set(`${r.estado}:${r.placa}`, r);
    },
    /** Último resultado de una placa, o null. */
    async ultima(estado, placa) {
      const r = ultimas.get(`${estado}:${placa}`);
      return r ? structuredClone(r) : null;
    },
    historial,
  };
}
