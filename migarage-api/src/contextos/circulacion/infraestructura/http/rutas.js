// Adaptador de entrada HTTP del contexto de circulación.
//   rutasPublicas -> /v1/circulacion        (Bearer, app)
//   rutasAdmin    -> /v1/circulacion/admin  (X-Admin-Key)
// Solo traduce HTTP <-> casos de uso; las reglas viven en dominio/ y aplicacion/.
import express from 'express';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosCirculacion>} CasosCirculacion */

/** @param {Awaited<ReturnType<CasosCirculacion['consultarCirculacion']>>} r */
export function consultaAJson(r) {
  return {
    placa: r.vehiculo.placa.valor,
    holograma: r.vehiculo.holograma.valor,
    fuente_holograma: r.fuenteHolograma,
    fecha: r.fecha,
    dia: r.dia,
    hora: r.hora,
    zona_horaria: r.zonaHoraria,
    circula: r.circula,
    restriccion_en_el_dia: r.restriccionEnElDia,
    horario_restriccion: r.horarioRestriccion,
    motivos: r.motivos,
    contingencia: r.contingencia,
    programa_suspendido: r.programaSuspendido,
  };
}

/** @param {Awaited<ReturnType<CasosCirculacion['calcularDiasNoCircula']>>} r */
export function diasAJson(r) {
  return {
    placa: r.vehiculo.placa.valor,
    holograma: r.vehiculo.holograma.valor,
    fuente_holograma: r.fuenteHolograma,
    regla: r.regla,
    horario_restriccion: r.horarioRestriccion,
    desde: r.desde,
    hasta: r.hasta,
    dias_no_circula: r.diasNoCircula,
    nota: r.nota,
  };
}

/** @param {CasosCirculacion} casos */
export function crearRutasPublicas(casos) {
  const router = express.Router();

  // ¿Circula? Body: { placa, holograma, discapacidad?, fecha?: AAAA-MM-DD, hora?: HH:MM }
  router.post('/consultas', async (req, res) => {
    const b = req.body ?? {};
    res.json(consultaAJson(await casos.consultarCirculacion({ placa: b.placa, holograma: b.holograma, discapacidad: b.discapacidad, fecha: b.fecha, hora: b.hora })));
  });

  // Días en que no circula. Body: { placa, holograma, discapacidad?, desde?: AAAA-MM-DD, dias?: 1..90 }
  router.post('/dias-no-circula', async (req, res) => {
    const b = req.body ?? {};
    res.json(diasAJson(await casos.calcularDiasNoCircula({ placa: b.placa, holograma: b.holograma, discapacidad: b.discapacidad, desde: b.desde, dias: b.dias })));
  });

  return router;
}

/** @param {CasosCirculacion} casos */
export function crearRutasAdmin(casos) {
  const router = express.Router();

  router.get('/vehiculos/:placa', async (req, res) => {
    res.json(await casos.obtenerVehiculo(req.params.placa));
  });
  router.put('/vehiculos/:placa', async (req, res) => {
    res.json(await casos.registrarVehiculo(req.params.placa, { holograma: req.body?.holograma, discapacidad: req.body?.discapacidad }));
  });
  router.delete('/vehiculos/:placa', async (req, res) => {
    await casos.eliminarVehiculo(req.params.placa);
    res.status(204).end();
  });

  // Body: { fecha, fase: 1|2, paridad?: 'par'|'impar', terminaciones_engomado?: [..], restricciones?: [..], notas? }
  router.post('/contingencias', async (req, res) => {
    const b = req.body ?? {};
    res.status(201).json(await casos.registrarContingencia({
      fecha: b.fecha, fase: b.fase, paridad: b.paridad, terminacionesEngomado: b.terminaciones_engomado, restricciones: b.restricciones, notas: b.notas,
    }));
  });
  router.get('/contingencias', async (req, res) => {
    res.json(await casos.listarContingencias({ desde: req.query.desde, hasta: req.query.hasta }));
  });
  router.delete('/contingencias/:fecha', async (req, res) => {
    await casos.eliminarContingencia(req.params.fecha);
    res.status(204).end();
  });
  router.post('/contingencias/sincronizar', async (_req, res) => {
    res.json(await casos.sincronizarContingencia());
  });

  router.post('/suspensiones', async (req, res) => {
    res.status(201).json(await casos.registrarSuspension({ fecha: req.body?.fecha, motivo: req.body?.motivo }));
  });
  router.get('/suspensiones', async (req, res) => {
    res.json(await casos.listarSuspensiones({ desde: req.query.desde, hasta: req.query.hasta }));
  });
  router.delete('/suspensiones/:fecha', async (req, res) => {
    await casos.eliminarSuspension(req.params.fecha);
    res.status(204).end();
  });

  // Reglas del programa (tablas reglas_*). PUT reemplaza el conjunto completo.
  router.get('/reglas', async (_req, res) => {
    res.json(await casos.obtenerReglas());
  });
  router.put('/reglas', async (req, res) => {
    res.json(await casos.reemplazarReglas(req.body));
  });

  return router;
}
