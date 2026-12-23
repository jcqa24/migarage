// Adaptador de entrada HTTP de flota.
//   rutasPublicas -> /v1/flota        (Bearer; cada cliente solo ve sus vehículos)
//   rutasAdmin    -> /v1/flota/admin  (X-Admin-Key; operador)
// Las rutas públicas leen la base de datos: ninguna consulta una página externa.
import express from 'express';
import { quien } from '../../../../compartido/infraestructura/limite.js';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosFlota>} CasosFlota */

/** cliente_id de una identidad de `quien()`: el sub del JWT tal cual, para poder cruzarlo con el CRM. @param {string} usuario */
export const clienteDe = (usuario) => usuario.replace(/^u:/, '');

/** @param {Awaited<ReturnType<CasosFlota['obtener']>>} v */
export function vehiculoAJson(v) {
  return {
    placa: v.placa,
    tipo_vehiculo: v.tipoVehiculo,
    estado_registro: v.estadoRegistro,
    holograma: v.holograma,
    discapacidad: v.discapacidad,
    dia_no_circula: v.noCircula?.dia ?? null,
    no_circula: v.noCircula,
    verificacion: {
      estado: v.verificacion.estado, // verificado | no_verificado | null (motos)
      semestre: v.verificacion.semestre,
      boleta: v.verificacion.boleta && { mime: v.verificacion.boleta.mime, subida_en: v.verificacion.boleta.subidaEn },
      estatus: v.verificacion.estatus,
      anio: v.verificacion.anio,
      periodo: v.verificacion.periodo,
      tipo_programa: v.verificacion.tipoPrograma,
      fuente: v.verificacion.fuente,
      mensaje: v.verificacion.mensaje,
    },
    multas: Object.fromEntries(Object.entries(v.multas).map(([entidad, m]) => [entidad, {
      estado: m.estado,
      total: m.total,
      monto_total: m.montoTotal,
      mensaje_cobertura: m.mensajeCobertura,
      consultado_en: m.consultadoEn,
      datos: m.multas,
    }])),
    tenencia: { estado: v.tenencia.estado, consultado_en: v.tenencia.consultadoEn },
    repuve: { estado: v.repuve.estado, ...v.repuve.datos, consultado_en: v.repuve.consultadoEn },
    sincronizado_en: v.sincronizadoEn,
    errores_sincronizacion: v.errores,
  };
}

const TAMANO_BOLETA = '5mb';

/** @param {CasosFlota} casos */
export function crearRutasPublicas(casos) {
  const router = express.Router();

  // Body: { placa, tipo_vehiculo: 'auto'|'moto', holograma (autos), estado_registro?, discapacidad? }
  router.post('/vehiculos', async (req, res) => {
    res.status(201).json(vehiculoAJson(await casos.registrar({ ...(req.body ?? {}), cliente_id: clienteDe(quien(req)) })));
  });
  router.get('/vehiculos', async (req, res) => {
    const datos = (await casos.listar(clienteDe(quien(req)))).map(vehiculoAJson);
    res.json({ total: datos.length, datos });
  });
  router.get('/vehiculos/:placa', async (req, res) => {
    res.json(vehiculoAJson(await casos.obtener(clienteDe(quien(req)), req.params.placa)));
  });
  router.delete('/vehiculos/:placa', async (req, res) => {
    await casos.eliminar(clienteDe(quien(req)), req.params.placa);
    res.status(204).end();
  });

  // Boleta de verificación de este semestre. Cuerpo: el archivo tal cual (JPG, PNG o PDF, máximo 5 MB).
  router.put('/vehiculos/:placa/verificacion/boleta', express.raw({ type: () => true, limit: TAMANO_BOLETA }), async (req, res) => {
    const contenido = Buffer.isBuffer(req.body) ? req.body : null;
    res.json(vehiculoAJson(await casos.subirBoleta({ clienteId: clienteDe(quien(req)), placa: req.params.placa, contenido })));
  });
  router.get('/vehiculos/:placa/verificacion/boleta', async (req, res) => {
    const b = await casos.obtenerBoleta(clienteDe(quien(req)), req.params.placa);
    res.set({ 'Content-Type': b.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment', 'Cache-Control': 'private, no-store' });
    res.send(Buffer.from(b.contenido));
  });
  return router;
}

/** @param {CasosFlota} casos */
export function crearRutasAdmin(casos) {
  const router = express.Router();

  /** @param {import('express').Response} res @param {Awaited<ReturnType<CasosFlota['consultarMultas']>>} r @param {number} estadoCaptcha */
  const responderMultas = (res, r, estadoCaptcha) => {
    if (r.estatus === 'completada') return res.json({ estatus: r.estatus, ...r.documento });
    res.status(estadoCaptcha).json({
      estatus: r.estatus,
      consulta_id: r.consultaId,
      captcha: { ...r.captcha, data_uri: `data:${r.captcha.mime};base64,${r.captcha.base64}` },
      expira_en_segundos: r.expiraEnSegundos,
      ...(r.error ? { error: r.error } : {}),
    });
  };

  // Alta desde el backend o el CRM. Body: igual que la ruta pública, más cliente_id.
  router.post('/vehiculos', async (req, res) => {
    const v = await casos.registrar(req.body ?? {});
    res.status(201).json({ cliente_id: v.clienteId, ...vehiculoAJson(v) });
  });

  // Lanza la sincronización sin esperar a la 1 a. m. No espera a que termine: puede tardar.
  router.post('/sincronizaciones', (_req, res) => {
    casos.sincronizarTodos().then(
      (r) => console.info('[flota] sincronización manual terminada', r),
      (e) => console.error('[flota] falló la sincronización manual', e),
    );
    res.status(202).json({ estatus: 'en_proceso' });
  });

  // Placas cuyas multas esperan un CAPTCHA (una vez cada una, aunque la tengan varios clientes)
  router.get('/captchas', async (_req, res) => {
    const datos = [...new Set((await casos.pendientesDeCaptcha()).map((v) => v.placa))];
    res.json({ total: datos.length, datos });
  });

  // Paso 1: 202 con el CAPTCHA, o 200 si ya había resultado de hoy
  router.post('/vehiculos/:placa/multas/:entidad', async (req, res) => {
    responderMultas(res, await casos.consultarMultas({ placa: req.params.placa, entidad: req.params.entidad }), 202);
  });
  // Paso 2. Body: { captcha }. 200 con las multas ya guardadas, o 422 con un CAPTCHA nuevo
  router.post('/captchas/:consulta_id', async (req, res) => {
    responderMultas(res, await casos.resolverCaptcha({ consultaId: req.params.consulta_id, captcha: req.body?.captcha }), 422);
  });
  return router;
}
