// Adaptador de entrada HTTP de la consulta vehicular.
import express from 'express';
import { quien } from '../../../../compartido/infraestructura/limite.js';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosConsultaVehicular>} CasosConsultaVehicular */
/** @typedef {import('../../dominio/informe.js').ResultadoServicio} ResultadoServicio */

/** @param {ResultadoServicio} s */
const servicioAJson = (s) => (s.estado === 'no_disponible' ? { estado: s.estado, error: s.error } : { estado: s.estado, datos: s.datos });

/** @param {Awaited<ReturnType<CasosConsultaVehicular['consultarPlaca']>>} r */
export function informeAJson(r) {
  const s = r.servicios;
  return {
    placa: r.placa,
    consultado_en: r.consultadoEn.toISOString(),
    estado_general: r.estadoGeneral,
    servicios: {
      circulacion: servicioAJson(s.circulacion),
      dias_no_circula: servicioAJson(s.diasNoCircula),
      multas: servicioAJson(s.multas),
      verificacion: servicioAJson(s.verificacion),
      tenencia: s.tenencia,
      repuve: servicioAJson(s.repuve),
    },
  };
}

/**
 * @param {CasosConsultaVehicular} casos
 * @param {{ limiteConsultasMultas: import('express').RequestHandler }} opciones
 *   cada consulta puede iniciar una consulta de multas: comparte el límite de /v1/multas/consultas
 */
export function crearRutasConsultaVehicular(casos, { limiteConsultasMultas }) {
  const router = express.Router();

  router.get('/estados', async (_req, res) => {
    const { verificacion, multas } = await casos.estadosDisponibles();
    res.json({ verificacion: { total: verificacion.length, datos: verificacion }, multas: { total: multas.length, datos: multas } });
  });

  // Body: { placa, holograma, discapacidad?, estado_registro?, estado_multas?, tipo_vehiculo?, municipio? }
  router.post('/placa', limiteConsultasMultas, async (req, res) => {
    const r = await casos.consultarPlaca({ ...(req.body ?? {}), usuario: quien(req) });
    res.status(r.estadoGeneral === 'no_disponible' ? 503 : 200).json(informeAJson(r));
  });

  // Paso 2 de las multas iniciadas aquí. Body: { captcha }. Responde el informe completo (como /placa)
  // con las multas resueltas; 422 con un CAPTCHA nuevo en servicios.multas si el texto no coincidió.
  router.post('/multas/:consulta_id/captcha', async (req, res) => {
    const r = await casos.resolverCaptchaMultas({ consultaId: req.params.consulta_id, captcha: req.body?.captcha, usuario: quien(req) });
    const multas = r.servicios.multas;
    if (multas.estado === 'requiere_captcha') {
      const error = /** @type {Record<string, any>} */ (multas.datos).error;
      return res.status(422).json({ ...informeAJson(r), ...(error ? { error } : {}) });
    }
    res.status(r.estadoGeneral === 'no_disponible' ? 503 : 200).json(informeAJson(r));
  });

  return router;
}
