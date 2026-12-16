// Adaptador MySQL / MariaDB del puerto RepositorioCirculacion.
// Recibe el pool compartido del servicio (src/compartido/infraestructura/mysql/pool.js).

/** @returns {import('../../aplicacion/puertos.js').RepositorioCirculacion & { pool: any }} */
export function crearRepositorioCirculacionMysql({ pool }) {

  // En MariaDB, JSON es alias de LONGTEXT y llega como string.
  const json = (x) => (typeof x === 'string' ? JSON.parse(x) : x);
  const filaVehiculo = (r) => r && { placa: r.placa, holograma: r.holograma, discapacidad: Boolean(r.discapacidad) };
  const filaContingencia = (r) => ({ fecha: r.fecha, fase: r.fase, restricciones: json(r.restricciones), fuente: r.fuente, notas: r.notas });

  return {
    pool,

    async obtenerVehiculo(placa) {
      const [rows] = await pool.query('SELECT placa, holograma, discapacidad FROM vehiculos WHERE placa = ?', [placa]);
      return filaVehiculo(rows[0]) ?? null;
    },
    async guardarVehiculo(v) {
      await pool.query(
        `INSERT INTO vehiculos (placa, holograma, discapacidad) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE holograma = VALUES(holograma), discapacidad = VALUES(discapacidad)`,
        [v.placa, v.holograma, v.discapacidad ? 1 : 0],
      );
      return { ...v, discapacidad: Boolean(v.discapacidad) };
    },
    async eliminarVehiculo(placa) {
      const [r] = await pool.query('DELETE FROM vehiculos WHERE placa = ?', [placa]);
      return r.affectedRows > 0;
    },

    async contingenciasEntre(desde, hasta) {
      const [rows] = await pool.query(
        'SELECT fecha, fase, restricciones, fuente, notas FROM contingencias WHERE fecha BETWEEN ? AND ? ORDER BY fecha',
        [desde, hasta],
      );
      return rows.map(filaContingencia);
    },
    async guardarContingencia(c, { respetarManual = false } = {}) {
      const params = [c.fecha, String(c.fase), JSON.stringify(c.restricciones), c.fuente, c.notas ?? null];
      if (respetarManual) {
        // Solo inserta/actualiza si no existe una manual para esa fecha. Se revisa dentro de una
        // transacción porque affectedRows no sirve aquí: mysql2 usa FOUND_ROWS y cuenta la fila
        // aunque no cambie.
        const cx = await pool.getConnection();
        try {
          await cx.beginTransaction();
          const [[prev]] = await cx.query('SELECT fuente FROM contingencias WHERE fecha = ? FOR UPDATE', [c.fecha]);
          if (prev?.fuente === 'manual') {
            await cx.rollback();
            return false;
          }
          await cx.query(
            `INSERT INTO contingencias (fecha, fase, restricciones, fuente, notas) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE fase = VALUES(fase), restricciones = VALUES(restricciones),
               fuente = VALUES(fuente), notas = VALUES(notas)`,
            params,
          );
          await cx.commit();
          return true;
        } catch (e) {
          await cx.rollback();
          throw e;
        } finally {
          cx.release();
        }
      }
      await pool.query(
        `INSERT INTO contingencias (fecha, fase, restricciones, fuente, notas) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE fase = VALUES(fase), restricciones = VALUES(restricciones),
           fuente = VALUES(fuente), notas = VALUES(notas)`,
        params,
      );
      return true;
    },
    async eliminarContingencia(fecha, { soloFuente } = {}) {
      const [r] = soloFuente
        ? await pool.query('DELETE FROM contingencias WHERE fecha = ? AND fuente = ?', [fecha, soloFuente])
        : await pool.query('DELETE FROM contingencias WHERE fecha = ?', [fecha]);
      return r.affectedRows > 0;
    },

    async suspensionesEntre(desde, hasta) {
      const [rows] = await pool.query('SELECT fecha, motivo FROM suspensiones WHERE fecha BETWEEN ? AND ? ORDER BY fecha', [desde, hasta]);
      return rows;
    },
    async guardarSuspension(s) {
      await pool.query('INSERT INTO suspensiones (fecha, motivo) VALUES (?, ?) ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)', [s.fecha, s.motivo]);
      return s;
    },
    async eliminarSuspension(fecha) {
      const [r] = await pool.query('DELETE FROM suspensiones WHERE fecha = ?', [fecha]);
      return r.affectedRows > 0;
    },

    // ---------- Reglas ----------
    async obtenerReglas() {
      const [[gen], [term], [hol], [sab], [cont]] = await Promise.all([
        pool.query('SELECT clave, valor FROM reglas_generales'),
        pool.query('SELECT terminacion, dia_semana, engomado FROM reglas_terminaciones'),
        pool.query('SELECT holograma, restringe_entre_semana, exento_total FROM reglas_hologramas'),
        pool.query('SELECT holograma, paridad, numero_sabado FROM reglas_sabados ORDER BY holograma, paridad, numero_sabado'),
        pool.query('SELECT fase, holograma, criterio FROM reglas_contingencia ORDER BY fase, holograma'),
      ]);
      if (!term.length || !hol.length) {
        throw new Error('Las tablas reglas_* están vacías: aplica las migraciones de BD/Juan (npm run db:up).');
      }
      const g = Object.fromEntries(gen.map((r) => [r.clave, r.valor]));
      const contingencia = { '1': [], '2': [] };
      for (const r of cont) contingencia[r.fase].push({ holograma: r.holograma, criterio: r.criterio });
      return {
        horario: { inicio: g.horario_inicio, fin: g.horario_fin },
        terminaciones: Object.fromEntries(term.map((r) => [r.terminacion, { dia: r.dia_semana, engomado: r.engomado }])),
        hologramas: Object.fromEntries(hol.map((r) => [r.holograma, { restringe_entre_semana: Boolean(r.restringe_entre_semana), exento_total: Boolean(r.exento_total) }])),
        sabados: sab.map((r) => ({ holograma: r.holograma, paridad: r.paridad, numero: r.numero_sabado })),
        contingencia,
      };
    },
    /** Reemplaza todas las reglas en una sola transacción (las reglas ya vienen validadas). */
    async guardarReglas(r) {
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        for (const t of ['reglas_generales', 'reglas_terminaciones', 'reglas_hologramas', 'reglas_sabados', 'reglas_contingencia']) {
          await cx.query(`DELETE FROM ${t}`);
        }
        await cx.query('INSERT INTO reglas_generales (clave, valor) VALUES ?', [[['horario_inicio', r.horario.inicio], ['horario_fin', r.horario.fin]]]);
        await cx.query('INSERT INTO reglas_terminaciones (terminacion, dia_semana, engomado) VALUES ?', [
          Object.entries(r.terminaciones).map(([t, x]) => [Number(t), x.dia, x.engomado]),
        ]);
        await cx.query('INSERT INTO reglas_hologramas (holograma, restringe_entre_semana, exento_total) VALUES ?', [
          Object.entries(r.hologramas).map(([h, x]) => [h, x.restringe_entre_semana ? 1 : 0, x.exento_total ? 1 : 0]),
        ]);
        if (r.sabados.length) {
          await cx.query('INSERT INTO reglas_sabados (holograma, paridad, numero_sabado) VALUES ?', [r.sabados.map((s) => [s.holograma, s.paridad, s.numero])]);
        }
        const cont = Object.entries(r.contingencia).flatMap(([fase, filas]) => filas.map((x) => [fase, x.holograma, x.criterio]));
        if (cont.length) await cx.query('INSERT INTO reglas_contingencia (fase, holograma, criterio) VALUES ?', [cont]);
        await cx.commit();
      } catch (e) {
        await cx.rollback();
        throw e;
      } finally {
        cx.release();
      }
      return this.obtenerReglas();
    },
  };
}
