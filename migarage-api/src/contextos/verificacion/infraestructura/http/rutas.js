// Adaptador de entrada HTTP del contexto de verificación.
// Solo traduce: query string -> caso de uso -> JSON en español con snake_case.
import express from 'express';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosVerificacion>} CasosVerificacion */
/** @typedef {import('../../aplicacion/casos-de-uso.js').RespuestaCalendario} RespuestaCalendario */

/** @param {RespuestaCalendario} r */
export function calendarioAJson(r) {
  const v = r.verificacion;
  return {
    estado: { clave: r.entidad.clave, nombre: r.entidad.nombre, base: 'estado_registro' },
    placa: r.placa.valor,
    tipo_vehiculo: r.tipoVehiculo.valor,
    municipio: r.municipio,
    anio: r.anio,
    verificacion: {
      estatus: v.estatus,
      terminacion: v.terminacion,
      periodo: v.periodo,
      tipo_programa: v.tipoPrograma,
      fuente: v.fuente,
      mensaje: v.mensaje,
    },
  };
}

/** @param {CasosVerificacion} casos */
export function crearRutasVerificacion(casos) {
  const router = express.Router();

  router.get('/estados', async (_req, res) => {
    const estados = await casos.listarEstados();
    res.json({ total: estados.length, datos: estados.map((e) => e.toJSON()) });
  });

  router.get('/calendario', async (req, res) => {
    const q = req.query;
    const r = await casos.consultarCalendario({
      estado: q.estado, placa: q.placa, tipoVehiculo: q.tipo_vehiculo, municipio: q.municipio,
    });
    res.json(calendarioAJson(r));
  });

  return router;
}
