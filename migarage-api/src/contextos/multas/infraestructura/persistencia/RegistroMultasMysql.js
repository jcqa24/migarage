// Adaptador MySQL / MariaDB del registro importado de multas.
// Tablas: multas_fuentes_registro, multas_registro y multas_importaciones
// (BD/Juan/2026_12_16_crear_tablas_multas_registro_up.sql).

/** @typedef {import('../../dominio/importacion.js').FilaRegistro} FilaRegistro */

const aIso = (s) => (s == null ? null : s.includes('T') ? s : `${s.replace(' ', 'T')}Z`); // DATETIME UTC -> ISO

/** @param {{ pool: import('mysql2/promise').Pool }} deps */
export function crearRegistroMultasMysql({ pool }) {
  /** @type {Map<string, number>} */
  const ids = new Map(); // las fuentes no cambian de id: evita una consulta por fila importada

  /** @param {string} entidad */
  async function idFuente(entidad) {
    if (ids.has(entidad)) return ids.get(entidad);
    const [rows] = await pool.query('SELECT id FROM multas_fuentes_registro WHERE entidad = ? LIMIT 1', [entidad]);
    // @ts-ignore filas de mysql2
    if (!rows[0]) throw new Error(`No hay fuente de registro para ${entidad}. Aplica las migraciones (npm run db:up).`);
    // @ts-ignore
    ids.set(entidad, rows[0].id);
    return ids.get(entidad);
  }

  return {
    // ----- RepositorioRegistro (escritura) -----
    /** @param {string} entidad */
    async iniciarImportacion(entidad) {
      const [r] = await pool.query(
        "INSERT INTO multas_importaciones (fuente_id, iniciada_en, estatus) VALUES (?, ?, 'en_curso')",
        [await idFuente(entidad), new Date()],
      );
      // @ts-ignore
      return String(r.insertId);
    },

    /** @param {string} entidad @param {FilaRegistro} f */
    async guardarMulta(entidad, f) {
      await pool.query(
        `INSERT INTO multas_registro
           (fuente_id, id_externo, folio, placa, motivo, monto, fecha, estatus, autoridad_tipo, autoridad, municipio, actualizado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           folio = VALUES(folio), placa = VALUES(placa), motivo = VALUES(motivo), monto = VALUES(monto),
           fecha = VALUES(fecha), estatus = VALUES(estatus), autoridad_tipo = VALUES(autoridad_tipo),
           autoridad = VALUES(autoridad), municipio = VALUES(municipio), actualizado_en = VALUES(actualizado_en)`,
        [await idFuente(entidad), f.idExterno, f.folio, f.placa, f.motivo, f.montoNumero, f.fecha, f.estatus,
          f.autoridadTipo, f.autoridad, f.municipio, new Date()],
      );
    },

    /** @param {string} id @param {{ estatus: string, leidas: number, insertadas: number, rechazadas: number, errores: object[] }} r */
    async terminarImportacion(id, r) {
      await pool.query(
        `UPDATE multas_importaciones
            SET terminada_en = ?, estatus = ?, leidas = ?, insertadas = ?, rechazadas = ?, errores = ?
          WHERE id = ?`,
        [new Date(), r.estatus, r.leidas, r.insertadas, r.rechazadas, JSON.stringify(r.errores), id],
      );
    },

    /** @param {string} entidad @param {string} estado @param {Date} sincronizadoEn */
    async actualizarEstadoFuente(entidad, estado, sincronizadoEn) {
      await pool.query('UPDATE multas_fuentes_registro SET estado = ?, ultima_sincronizacion = ? WHERE entidad = ?', [estado, sincronizadoEn, entidad]);
    },

    // ----- Lectura para FuenteRegistro -----
    /** @param {string} entidad */
    async estadoFuente(entidad) {
      const [rows] = await pool.query(
        'SELECT nombre, estado, ultima_sincronizacion FROM multas_fuentes_registro WHERE entidad = ? LIMIT 1',
        [entidad],
      );
      // @ts-ignore
      const f = rows[0];
      return f ? { nombre: f.nombre, estado: f.estado, ultimaSincronizacion: aIso(f.ultima_sincronizacion) } : null;
    },

    /** @param {string} entidad @param {string} placa */
    async buscarPorPlaca(entidad, placa) {
      const [rows] = await pool.query(
        `SELECT m.id_externo, m.folio, m.placa, m.motivo, m.monto, m.fecha, m.estatus, m.autoridad_tipo, m.autoridad, m.municipio
           FROM multas_registro m
           JOIN multas_fuentes_registro f ON f.id = m.fuente_id
          WHERE f.entidad = ? AND m.placa = ?
          ORDER BY m.fecha DESC, m.id DESC`,
        [entidad, placa],
      );
      // @ts-ignore
      return rows.map((r) => ({
        idExterno: r.id_externo, folio: r.folio, placa: r.placa, motivo: r.motivo,
        montoNumero: r.monto == null ? null : Number(r.monto), fecha: r.fecha, estatus: r.estatus,
        autoridadTipo: r.autoridad_tipo, autoridad: r.autoridad, municipio: r.municipio,
      }));
    },
  };
}
