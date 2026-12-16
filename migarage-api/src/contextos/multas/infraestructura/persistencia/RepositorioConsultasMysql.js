// Adaptador MySQL / MariaDB del puerto RepositorioConsultas. Tablas: multas_consultas y multas_detalle.
// El resultado completo se guarda en JSON (el formato del portal aún se está calibrando);
// el detalle por folio queda en su propia tabla para poder detectar multas nuevas.

const aIso = (s) => (s.includes('T') ? s : `${s.replace(' ', 'T')}Z`); // DATETIME UTC -> ISO
const json = (x) => (typeof x === 'string' ? JSON.parse(x) : x); // MariaDB entrega JSON como texto

/** @returns {import("../../aplicacion/puertos.js").RepositorioConsultas} */
export function crearRepositorioConsultasMysql({ pool }) {
  return {
    async guardar(res, usuario) {
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        const [r] = await cx.query(
          `INSERT INTO multas_consultas (estado, placa, usuario, fuente, total_multas, monto_total, resultado, consultado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [res.estado, res.placa, String(usuario).slice(0, 120), res.fuente ?? null, res.total_multas ?? 0, res.monto_total ?? 0,
            JSON.stringify(res), new Date(res.consultado_en)],
        );
        const filas = (res.multas ?? []).map((m) => [
          r.insertId,
          m.folio ? String(m.folio).slice(0, 40) : null,
          m.fecha ? String(m.fecha).slice(0, 20) : null,
          m.motivo ? String(m.motivo).slice(0, 500) : null,
          Number.isFinite(m.monto_numero) ? m.monto_numero : null,
          m.estatus ? String(m.estatus).slice(0, 40) : null,
        ]);
        if (filas.length) {
          await cx.query('INSERT INTO multas_detalle (consulta_id, folio, fecha, motivo, monto, estatus) VALUES ?', [filas]);
        }
        await cx.commit();
      } catch (e) {
        await cx.rollback();
        throw e;
      } finally {
        cx.release();
      }
    },

    async ultima(estado, placa) {
      const [rows] = await pool.query(
        `SELECT resultado, consultado_en FROM multas_consultas
         WHERE estado = ? AND placa = ? ORDER BY consultado_en DESC, id DESC LIMIT 1`,
        [estado, placa],
      );
      if (!rows[0]) return null;
      return { ...json(rows[0].resultado), consultado_en: aIso(rows[0].consultado_en) };
    },
  };
}
