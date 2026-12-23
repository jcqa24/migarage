// Adaptador de entrada HTTP del contexto REPUVE (/v1/repuve, Bearer).
// Solo traduce: cuerpo / parámetros -> caso de uso -> JSON en español con snake_case.
import express from 'express';
import { crearLimitador, quien } from '../../../../compartido/infraestructura/limite.js';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosRepuve>} CasosRepuve */
/** @typedef {import('../../aplicacion/puertos.js').ConsultaRepuve} ConsultaRepuve */

/** @param {ConsultaRepuve & { desdeCache?: boolean }} c */
export function consultaAJson(c) {
  return {
    ...(c.desdeCache === undefined ? {} : { desde_cache: c.desdeCache }),
    consulta_id: c.id,
    tipo_busqueda: c.tipo,
    valor: c.valor,
    estatus: c.estatus,
    proveedor: c.proveedor,
    vehiculo: c.vehiculo,
    alertas: c.alertas,
    mensaje: c.mensaje,
    error: c.error,
    consultado_en: c.consultadoEn,
    actualizado_en: c.actualizadoEn,
  };
}

/** Cada consulta al proveedor tiene costo: límite propio por usuario. @param {number} max */
export const crearLimiteRepuve = (max) =>
  crearLimitador({ max, nombre: 'repuve', mensaje: 'Demasiadas consultas REPUVE. Espera un minuto.' });

/**
 * @param {CasosRepuve} casos
 * @param {{ limiteConsultas: import('express').RequestHandler }} opciones
 */
export function crearRutasRepuve(casos, { limiteConsultas }) {
  const router = express.Router();

  // Body: { tipo_busqueda: 'placa'|'niv'|'nci'|'folio', valor }
  router.post('/consultas', limiteConsultas, async (req, res) => {
    const b = req.body ?? {};
    const c = await casos.consultar({ tipo: b.tipo_busqueda, valor: b.valor, usuario: quien(req) });
    res.json(consultaAJson(c));
  });

  router.get('/consultas/:id', async (req, res) => {
    res.json(consultaAJson(await casos.obtener({ id: req.params.id })));
  });

  router.get('/historial/:tipo/:valor', async (req, res) => {
    const { criterio, consultas } = await casos.historial({ tipo: req.params.tipo, valor: req.params.valor });
    res.json({ tipo_busqueda: criterio.tipo, valor: criterio.valor, total: consultas.length, datos: consultas.map(consultaAJson) });
  });

  return router;
}
