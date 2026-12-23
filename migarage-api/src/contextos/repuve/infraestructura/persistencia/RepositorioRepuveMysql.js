// Adaptador MySQL / MariaDB del puerto RepositorioRepuve. Tabla: repuve_consultas.
// La respuesta cruda del proveedor se guarda solo para auditoría; la API nunca la expone.

const aIso = (s) => (s.includes('T') ? s : `${s.replace(' ', 'T')}Z`); // DATETIME UTC -> ISO
const json = (x) => (typeof x === 'string' ? JSON.parse(x) : x); // MariaDB entrega JSON como texto
const aJson = (x) => (x === undefined || x === null ? null : JSON.stringify(x));

const COLUMNAS = `id, tipo_busqueda, valor, estatus, proveedor, vehiculo, alertas, mensaje, error, consultado_en, actualizado_en`;

/** @returns {import('../../aplicacion/puertos.js').ConsultaRepuve} */
const deFila = (f) => ({
  id: Number(f.id),
  tipo: f.tipo_busqueda,
  valor: f.valor,
  estatus: f.estatus,
  proveedor: f.proveedor,
  vehiculo: json(f.vehiculo) ?? null,
  alertas: json(f.alertas) ?? [],
  mensaje: f.mensaje,
  error: f.error,
  consultadoEn: aIso(f.consultado_en),
  actualizadoEn: aIso(f.actualizado_en),
});

/**
 * @param {{ pool: import('mysql2/promise').Pool }} deps
 * @returns {import('../../aplicacion/puertos.js').RepositorioRepuve}
 */
export function crearRepositorioRepuveMysql({ pool }) {
  return {
    async crear({ criterio, proveedor, usuario, en }) {
      const [r] = await pool.query(
        `INSERT INTO repuve_consultas (tipo_busqueda, valor, estatus, proveedor, usuario, consultado_en, actualizado_en)
         VALUES (?, ?, 'en_proceso', ?, ?, ?, ?)`,
        [criterio.tipo, criterio.valor, String(proveedor).slice(0, 100), String(usuario).slice(0, 120), en, en],
      );
      return Number(/** @type {import('mysql2').ResultSetHeader} */ (r).insertId);
    },

    async finalizar(id, d) {
      await pool.query(
        `UPDATE repuve_consultas
         SET estatus = ?, vehiculo = ?, alertas = ?, mensaje = ?, error = ?, respuesta_original = ?, actualizado_en = ?
         WHERE id = ?`,
        [d.estatus, aJson(d.vehiculo), aJson(d.alertas), d.mensaje ?? null, d.error ?? null, aJson(d.respuestaOriginal), d.en, id],
      );
    },

    async obtener(id) {
      const [rows] = await pool.query(`SELECT ${COLUMNAS} FROM repuve_consultas WHERE id = ? LIMIT 1`, [id]);
      const f = /** @type {any[]} */ (rows)[0];
      return f ? deFila(f) : null;
    },

    async historial(criterio, limite) {
      const [rows] = await pool.query(
        `SELECT ${COLUMNAS} FROM repuve_consultas
         WHERE tipo_busqueda = ? AND valor = ? ORDER BY consultado_en DESC, id DESC LIMIT ?`,
        [criterio.tipo, criterio.valor, limite],
      );
      return /** @type {any[]} */ (rows).map(deFila);
    },
  };
}
