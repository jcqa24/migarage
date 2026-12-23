// Adaptador MySQL / MariaDB del puerto RepositorioFlota. Tablas: clientes_vehiculos, multas y verificacion_boletas.
import { ENTIDADES_MULTAS, multasPendientes } from '../../dominio/VehiculoCliente.js';

/** @typedef {import('../../dominio/VehiculoCliente.js').VehiculoCliente} VehiculoCliente */

/** Columna con el estado de multas de cada entidad. @type {Record<string, string>} */
const COLUMNA_MULTAS = { CMX: 'multas_cdmx_estado', MEX: 'multas_edomex_estado', MOR: 'multas_morelos_estado' };

const aIso = (/** @type {string | null} */ s) => (s == null ? null : s.includes('T') ? s : `${s.replace(' ', 'T')}Z`); // DATETIME UTC -> ISO
const aFecha = (/** @type {string | null} */ s) => (s == null ? null : new Date(s));
const json = (/** @type {any} */ x) => (typeof x === 'string' ? JSON.parse(x) : x); // MariaDB entrega JSON como texto
const aJson = (/** @type {unknown} */ x) => (x == null ? null : JSON.stringify(x));
const cortar = (/** @type {unknown} */ x, /** @type {number} */ max) => (x == null || x === '' ? null : String(x).slice(0, max));

/** @param {any} f fila de clientes_vehiculos @param {any[]} multas filas de multas del vehículo @returns {VehiculoCliente} */
function deFila(f, multas) {
  const resumen = json(f.multas_resumen) ?? {};
  return {
    id: Number(f.id),
    clienteId: f.cliente_id,
    placa: f.placa,
    tipoVehiculo: f.tipo_vehiculo,
    estadoRegistro: f.estado_registro,
    holograma: f.holograma,
    discapacidad: Boolean(f.discapacidad),
    noCircula: json(f.no_circula) ?? null,
    multas: Object.fromEntries(ENTIDADES_MULTAS.map((e) => [e, {
      ...multasPendientes(),
      ...resumen[e],
      estado: f[COLUMNA_MULTAS[e]],
      multas: multas.filter((m) => m.entidad === e).map((m) => json(m.datos)),
    }])),
    tenencia: { estado: f.tenencia_estado, consultadoEn: aIso(f.tenencia_consultada_en) },
    repuve: { estado: f.repuve_estado, datos: json(f.repuve) ?? null, consultadoEn: aIso(f.repuve_consultado_en) },
    sincronizadoEn: aIso(f.sincronizado_en),
    errores: json(f.errores_sincronizacion) ?? {},
  };
}

/**
 * @param {{ pool: import('mysql2/promise').Pool }} deps
 * @returns {import('../../aplicacion/puertos.js').RepositorioFlota}
 */
export function crearRepositorioFlotaMysql({ pool }) {
  /** @param {string} condicion @param {unknown[]} valores */
  async function buscar(condicion, valores) {
    const [filas] = /** @type {[any[], any]} */ (await pool.query(`SELECT * FROM clientes_vehiculos WHERE ${condicion}`, valores));
    if (!filas.length) return [];
    const [multas] = /** @type {[any[], any]} */ (await pool.query(
      'SELECT vehiculo_id, entidad, datos FROM multas WHERE vehiculo_id IN (?) ORDER BY id', [filas.map((f) => f.id)],
    ));
    const porVehiculo = Map.groupBy(multas, (m) => Number(m.vehiculo_id));
    return filas.map((f) => deFila(f, porVehiculo.get(Number(f.id)) ?? []));
  }

  return {
    async guardarRegistro(r, en) {
      await pool.query(
        `INSERT INTO clientes_vehiculos (cliente_id, placa, tipo_vehiculo, estado_registro, holograma, discapacidad, creado_en, actualizado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE tipo_vehiculo = VALUES(tipo_vehiculo), estado_registro = VALUES(estado_registro),
           holograma = VALUES(holograma), discapacidad = VALUES(discapacidad), actualizado_en = VALUES(actualizado_en)`,
        [r.clienteId, r.placa, r.tipoVehiculo, r.estadoRegistro, r.holograma, r.discapacidad, en, en],
      );
      return (await buscar('cliente_id = ? AND placa = ?', [r.clienteId, r.placa]))[0];
    },

    async guardarSituacion(v, entidades) {
      const resumen = Object.fromEntries(Object.entries(v.multas).map(([e, { estado: _estado, multas: _multas, ...resto }]) => [e, resto]));
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        const [r] = await cx.query(
          `UPDATE clientes_vehiculos SET dia_no_circula = ?, no_circula = ?,
             ${ENTIDADES_MULTAS.map((e) => `${COLUMNA_MULTAS[e]} = ?`).join(', ')}, multas_resumen = ?,
             tenencia_estado = ?, tenencia_consultada_en = ?, repuve_estado = ?, repuve = ?, repuve_consultado_en = ?,
             sincronizado_en = ?, errores_sincronizacion = ?, actualizado_en = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [v.noCircula?.dia ?? null, aJson(v.noCircula), ...ENTIDADES_MULTAS.map((e) => v.multas[e].estado), aJson(resumen),
            v.tenencia.estado, aFecha(v.tenencia.consultadoEn), v.repuve.estado, aJson(v.repuve.datos), aFecha(v.repuve.consultadoEn),
            aFecha(v.sincronizadoEn), Object.keys(v.errores).length ? aJson(v.errores) : null, v.id],
        );
        // Si lo borraron mientras se consultaba, no hay vehículo al cual ligar las multas.
        if (entidades.length && /** @type {import('mysql2').ResultSetHeader} */ (r).affectedRows) {
          await cx.query('DELETE FROM multas WHERE vehiculo_id = ? AND entidad IN (?)', [v.id, entidades]);
          const filas = entidades.flatMap((e) => v.multas[e].multas.map((m) => [
            v.id, e, cortar(m.folio, 100), cortar(m.fecha, 20), m.motivo ?? null, m.monto_numero ?? null,
            cortar(m.estatus, 40), cortar(m.autoridad, 180), JSON.stringify(m), aFecha(v.multas[e].consultadoEn),
          ]));
          if (filas.length) {
            await cx.query('INSERT INTO multas (vehiculo_id, entidad, folio, fecha, motivo, monto, estatus, autoridad, datos, consultado_en) VALUES ?', [filas]);
          }
        }
        await cx.commit();
      } catch (e) {
        await cx.rollback();
        throw e;
      } finally {
        cx.release();
      }
    },

    async obtener(clienteId, placa) { return (await buscar('cliente_id = ? AND placa = ?', [clienteId, placa]))[0] ?? null; },
    async obtenerPorId(id) { return (await buscar('id = ?', [id]))[0] ?? null; },
    listarCliente: (clienteId) => buscar('cliente_id = ? ORDER BY placa', [clienteId]),
    listarPorPlaca: (placa) => buscar('placa = ? ORDER BY id', [placa]),
    listarConError: (codigo) => buscar(`JSON_SEARCH(errores_sincronizacion, 'one', ?, NULL, '$.*.codigo') IS NOT NULL ORDER BY id`, [codigo]),

    async listarAutos() {
      const [filas] = /** @type {[any[], any]} */ (await pool.query(
        "SELECT cliente_id, placa, holograma, discapacidad FROM clientes_vehiculos WHERE tipo_vehiculo = 'auto' ORDER BY cliente_id, placa",
      ));
      return filas.map((f) => ({ clienteId: f.cliente_id, placa: f.placa, holograma: f.holograma, discapacidad: Boolean(f.discapacidad) }));
    },

    async idsSinSincronizarDesde(antesDe) {
      const [filas] = /** @type {[any[], any]} */ (await pool.query(
        'SELECT id FROM clientes_vehiculos WHERE sincronizado_en IS NULL OR sincronizado_en < ? ORDER BY id', [antesDe],
      ));
      return filas.map((f) => Number(f.id));
    },

    async eliminar(clienteId, placa) {
      const [r] = await pool.query('DELETE FROM clientes_vehiculos WHERE cliente_id = ? AND placa = ?', [clienteId, placa]);
      return /** @type {import('mysql2').ResultSetHeader} */ (r).affectedRows > 0;
    },

    async guardarBoleta(id, semestre, b, en) {
      await pool.query(
        `INSERT INTO verificacion_boletas (vehiculo_id, semestre, mime, contenido, subida_en) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE mime = VALUES(mime), contenido = VALUES(contenido), subida_en = VALUES(subida_en)`,
        [id, semestre, b.mime, Buffer.from(b.contenido), en],
      );
    },
    async boletasDe(ids, semestre) {
      if (!ids.length) return new Map();
      const [filas] = /** @type {[any[], any]} */ (await pool.query(
        'SELECT vehiculo_id, mime, subida_en FROM verificacion_boletas WHERE semestre = ? AND vehiculo_id IN (?)', [semestre, ids],
      ));
      return new Map(filas.map((f) => [Number(f.vehiculo_id), { mime: f.mime, subidaEn: /** @type {string} */ (aIso(f.subida_en)) }]));
    },
    async obtenerBoleta(id, semestre) {
      const [filas] = /** @type {[any[], any]} */ (await pool.query(
        'SELECT mime, contenido FROM verificacion_boletas WHERE vehiculo_id = ? AND semestre = ?', [id, semestre],
      ));
      return filas[0] ? { mime: filas[0].mime, contenido: filas[0].contenido } : null;
    },
  };
}
