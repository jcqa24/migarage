// Adaptadores MySQL / MariaDB. Los teléfonos son de SIGEV (solo lectura); los envíos, propios.

/** @param {{ pool: import('mysql2/promise').Pool }} deps @returns {import('../../aplicacion/puertos.js').RepositorioTelefonos} */
export function crearRepositorioTelefonosMysql({ pool }) {
  return {
    async de(clienteIds) {
      const ids = clienteIds.filter((id) => /^\d+$/.test(id)).map(Number); // ent_contribuyente.id
      if (!ids.length) return new Map();
      const [filas] = /** @type {[any[], any]} */ (await pool.query(
        `SELECT DISTINCT ent_contribuyente_id AS cliente, value AS token FROM ent_token_notificaciones_contribuyente
         WHERE ent_contribuyente_id IN (?) AND value IS NOT NULL AND value <> ''`, [ids],
      ));
      /** @type {Map<string, string[]>} */
      const r = new Map();
      for (const f of filas) r.set(String(f.cliente), [...(r.get(String(f.cliente)) ?? []), f.token]);
      return r;
    },
  };
}

/** @param {{ pool: import('mysql2/promise').Pool }} deps @returns {import('../../aplicacion/puertos.js').RepositorioEnvios} */
export function crearRepositorioEnviosMysql({ pool }) {
  return {
    async reservar({ clienteId, tipo, fecha }, { titulo, cuerpo }, en) {
      try {
        await pool.query(
          'INSERT INTO notificaciones_enviadas (cliente_id, tipo, fecha, titulo, cuerpo, enviado_en) VALUES (?, ?, ?, ?, ?, ?)',
          [clienteId, tipo, fecha, titulo, cuerpo, en],
        );
        return true;
      } catch (e) {
        if (/** @type {any} */ (e).code === 'ER_DUP_ENTRY') return false;
        throw e;
      }
    },
    async liberar({ clienteId, tipo, fecha }) {
      await pool.query('DELETE FROM notificaciones_enviadas WHERE cliente_id = ? AND tipo = ? AND fecha = ?', [clienteId, tipo, fecha]);
    },
  };
}
