// Adaptador de entrada HTTP del contexto de multas.
//   rutasPublicas -> /v1/multas        (Bearer, app)
//   rutasAdmin    -> /v1/multas/admin  (X-Admin-Key)
// Flujo para portales con CAPTCHA:
//   1) POST /consultas              -> 202 con el CAPTCHA (o 200 con el resultado)
//   2) POST /consultas/:id/captcha  -> 200 con el resultado, o 422 con un CAPTCHA nuevo
import express from 'express';
import { parse } from 'csv-parse/sync';
import { ErrorApi } from '../../../../compartido/infraestructura/http/errores.js';
import { crearLimitador, quien } from '../../../../compartido/infraestructura/limite.js';

/** @typedef {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosMultas>} CasosMultas */

/** @param {Awaited<ReturnType<CasosMultas['iniciarConsulta']>>} r */
export function resultadoAJson(r) {
  if (r.estatus === 'completada') return { estatus: 'completada', desde_cache: r.desdeCache, ...r.resultado };
  return {
    estatus: 'requiere_captcha',
    consulta_id: r.consultaId,
    captcha: { mime: r.captcha.mime, base64: r.captcha.base64, data_uri: `data:${r.captcha.mime};base64,${r.captcha.base64}` },
    expira_en_segundos: r.expiraEnSegundos,
    ...(r.error ? { error: r.error } : {}),
  };
}

/** Límite de consultas nuevas por usuario; lo comparten /v1/multas y la consulta vehicular. @param {number} max */
export const crearLimiteConsultas = (max) =>
  crearLimitador({ max, nombre: 'multas', mensaje: 'Demasiadas consultas de multas. Espera un minuto.' });

/**
 * @param {CasosMultas} casos
 * @param {{ limiteConsultas: import('express').RequestHandler }} opciones
 */
export function crearRutasPublicas(casos, { limiteConsultas }) {
  const router = express.Router();

  router.get('/estados', (_req, res) => {
    const datos = casos.estadosDisponibles().map((e) => ({ clave: e.entidad.clave, nombre: e.entidad.nombre, fuente: e.fuente, tipo: e.tipo }));
    res.json({ total: datos.length, datos });
  });

  // Paso 1. Body: { placa, estado?: 'CMX' | 'MOR' (también 'cdmx'), forzar?: boolean }
  router.post('/consultas', limiteConsultas, async (req, res) => {
    const b = req.body ?? {};
    const r = await casos.iniciarConsulta({ estado: b.estado, placa: b.placa, forzar: b.forzar === true, usuario: quien(req) });
    res.status(r.estatus === 'requiere_captcha' ? 202 : 200).json(resultadoAJson(r));
  });

  // Paso 2. Body: { captcha }
  router.post('/consultas/:id/captcha', async (req, res) => {
    const r = await casos.resolverCaptcha({ consultaId: req.params.id, captcha: req.body?.captcha, usuario: quien(req) });
    res.status(r.estatus === 'requiere_captcha' ? 422 : 200).json(resultadoAJson(r));
  });

  // Último resultado sin CAPTCHA. Query: ?estado=CMX
  router.get('/:placa', async (req, res) => {
    res.json(resultadoAJson(await casos.ultimoResultado({ estado: req.query.estado, placa: req.params.placa, usuario: quien(req) })));
  });

  return router;
}

/**
 * @param {CasosMultas} casos
 * @param {{ limiteCsv: string }} opciones  tamaño máximo del archivo, p. ej. '10mb'
 */
export function crearRutasAdmin(casos, { limiteCsv }) {
  const router = express.Router();

  // Importa el registro oficial de un estado. Cuerpo: el CSV tal cual (Content-Type: text/csv).
  // Query: ?estado=MOR
  router.post('/importaciones', express.text({ type: ['text/csv', 'text/plain'], limit: limiteCsv }), async (req, res) => {
    if (typeof req.body !== 'string' || !req.body.trim()) {
      throw new ErrorApi(400, 'CSV_REQUERIDO', 'Envía el archivo CSV en el cuerpo con Content-Type: text/csv.');
    }
    let filas;
    try {
      filas = parse(req.body, { columns: (h) => h.map((x) => String(x).trim().toLowerCase()), bom: true, skip_empty_lines: true, trim: true });
    } catch (e) {
      throw new ErrorApi(400, 'CSV_INVALIDO', `El CSV no se pudo leer: ${e instanceof Error ? e.message : e}`);
    }
    const r = await casos.importarRegistro({ estado: req.query.estado, filas });
    res.status(201).json({
      importacion_id: r.importacionId,
      estado: r.entidad.clave,
      estatus: r.estatus,
      estado_fuente: r.estadoFuente,
      leidas: r.leidas,
      insertadas: r.insertadas,
      rechazadas: r.rechazadas,
      errores: r.errores,
    });
  });

  return router;
}
