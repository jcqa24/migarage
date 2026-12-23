// Adaptadores en memoria (demo y pruebas).

/** @param {Record<string, string[]>} [tokens] por cliente @returns {import('../../aplicacion/puertos.js').RepositorioTelefonos} */
export function crearRepositorioTelefonosMemoria(tokens = {}) {
  return { async de(ids) { return new Map(ids.filter((id) => tokens[id]).map((id) => [id, tokens[id]])); } };
}

/** @returns {import('../../aplicacion/puertos.js').RepositorioEnvios} */
export function crearRepositorioEnviosMemoria() {
  const hechos = new Set();
  const llave = (/** @type {import('../../aplicacion/puertos.js').ClaveEnvio} */ k) => `${k.tipo}|${k.fecha}|${k.clienteId}`;
  return {
    async reservar(k) {
      if (hechos.has(llave(k))) return false;
      hechos.add(llave(k));
      return true;
    },
    async liberar(k) { hechos.delete(llave(k)); },
  };
}
