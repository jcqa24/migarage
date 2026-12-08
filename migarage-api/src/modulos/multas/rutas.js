// Módulo multas: consulta de infracciones por placa en portales oficiales (hoy: SAF CDMX).
// Flujo en dos pasos porque el portal pide CAPTCHA:
//   1) POST /consultas              -> abre sesión en el portal y devuelve el CAPTCHA (o el resultado en caché)
//   2) POST /consultas/:id/captcha  -> el usuario teclea el CAPTCHA, se consulta y se guarda el resultado
import express from 'express';
import { randomUUID } from 'node:crypto';
import { crearFuenteCdmx, ErrorFuente } from './fuentes/cdmx.js';
import { TtlStore } from '../../comun/ttl-store.js';
import { ErrorApi } from '../../comun/errores.js';
import { normalizarPlaca } from '../../comun/placa.js';
import { crearLimitador, crearSemaforo, quien } from '../../comun/limite.js';

const PLACA_RE = /^[A-Z0-9]{5,8}$/;
const REINTENTOS_CAPTCHA = 3;

const STATUS_FUENTE = {
  CAPTCHA_INCORRECTO: 422,
  SESION_EXPIRADA: 422,
  PLACA_RECHAZADA: 422,
  PORTAL_NO_DISPONIBLE: 502,
  RESPUESTA_NO_RECONOCIDA: 502,
  FORMULARIO_NO_ENCONTRADO: 502,
};

/**
 * @param {object} deps
 * @param {object} deps.repo                  repositorio de resultados (MySQL o memoria)
 * @param {object} [deps.fuentes]             { cdmx: fuente, ... } con iniciar() y consultar()
 * @param {number} [deps.ttlSesionMs]         vida de la sesión del portal / CAPTCHA
 * @param {number} [deps.ttlCacheMs]          antigüedad máxima de un resultado para reutilizarlo
 * @param {number} [deps.consultasPorMinuto]  consultas nuevas por usuario y minuto
 * @param {number} [deps.maxConcurrentes]     peticiones simultáneas al portal en todo el servicio
 */
export function crearModuloMultas({
  repo,
  fuentes = { cdmx: crearFuenteCdmx() },
  ttlSesionMs = Number(process.env.MULTAS_SESION_SEG ?? 240) * 1000,
  ttlCacheMs = Number(process.env.MULTAS_CACHE_MIN ?? 30) * 60_000,
  consultasPorMinuto = Number(process.env.MULTAS_CONSULTAS_POR_MIN ?? 5),
  maxConcurrentes = Number(process.env.MULTAS_MAX_CONCURRENTES ?? 3),
}) {
  // Sesiones del portal (cookies + CSRF): efímeras, en memoria. Ver DISENO.md §6.
  const sesiones = new TtlStore(ttlSesionMs);
  const alPortal = crearSemaforo(maxConcurrentes);
  const limiteConsultas = crearLimitador({
    max: consultasPorMinuto,
    nombre: 'multas',
    mensaje: 'Demasiadas consultas de multas. Espera un minuto.',
  });

  function elegirFuente(estado) {
    const fuente = fuentes[estado];
    if (!fuente) throw new ErrorApi(400, 'ESTADO_NO_SOPORTADO', `Estados disponibles: ${Object.keys(fuentes).join(', ')}`);
    return fuente;
  }

  function validarPlaca(p) {
    const placa = normalizarPlaca(p);
    if (!PLACA_RE.test(placa)) throw new ErrorApi(400, 'PLACA_INVALIDA', 'La placa debe tener de 5 a 8 caracteres alfanuméricos, sin espacios ni guiones.');
    return placa;
  }

  async function terminar(req, fuente, estado, st, placa, textoCaptcha) {
    const r = await alPortal(() => fuente.consultar(st, placa, textoCaptcha));
    const res = { estado, fuente: fuente.nombre, consultado_en: new Date().toISOString(), ...r };
    await repo.guardar(res, quien(req));
    return res;
  }

  const r = express.Router();

  // Paso 1. Body: { placa, estado?: 'cdmx', forzar?: boolean }
  r.post('/consultas', limiteConsultas, async (req, res) => {
    const b = req.body ?? {};
    const estado = String(b.estado || 'cdmx').toLowerCase();
    const fuente = elegirFuente(estado);
    const placa = validarPlaca(b.placa);

    if (!b.forzar) {
      const previo = await repo.ultima(estado, placa);
      if (previo && Date.now() - Date.parse(previo.consultado_en) < ttlCacheMs) {
        return res.json({ estatus: 'completada', desde_cache: true, ...previo });
      }
    }

    const { estado: st, captcha } = await alPortal(() => fuente.iniciar());
    if (!captcha) {
      const resultado = await terminar(req, fuente, estado, st, placa, null);
      return res.json({ estatus: 'completada', desde_cache: false, ...resultado });
    }
    const id = randomUUID();
    sesiones.set(id, { estado, placa, st, intentos: 0, dueno: quien(req) });
    res.status(202).json(respuestaCaptcha(id, captcha, ttlSesionMs));
  });

  // Paso 2. Body: { captcha }
  r.post('/consultas/:id/captcha', async (req, res) => {
    const id = req.params.id;
    const s = sesiones.get(id);
    // Una consulta solo la puede continuar quien la inició.
    if (!s || s.dueno !== quien(req)) throw new ErrorApi(404, 'CONSULTA_NO_ENCONTRADA', 'La consulta no existe o expiró. Inicia una nueva.');
    const textoCaptcha = String(req.body?.captcha ?? '').trim();
    if (!textoCaptcha) throw new ErrorApi(400, 'CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA en "captcha".');
    const fuente = fuentes[s.estado];
    try {
      const resultado = await terminar(req, fuente, s.estado, s.st, s.placa, textoCaptcha);
      sesiones.delete(id);
      res.json({ estatus: 'completada', desde_cache: false, ...resultado });
    } catch (e) {
      if (e instanceof ErrorFuente && ['CAPTCHA_INCORRECTO', 'SESION_EXPIRADA'].includes(e.codigo) && s.intentos < REINTENTOS_CAPTCHA) {
        // Nueva sesión + nuevo CAPTCHA con el mismo id
        const { estado: st, captcha } = await alPortal(() => fuente.iniciar());
        sesiones.set(id, { ...s, st, intentos: s.intentos + 1 });
        throw new ErrorApi(422, e.codigo, e.message, respuestaCaptcha(id, captcha, ttlSesionMs));
      }
      sesiones.delete(id);
      throw e;
    }
  });

  // Último resultado guardado, sin CAPTCHA. Query: ?estado=cdmx
  r.get('/:placa', async (req, res) => {
    const estado = String(req.query.estado || 'cdmx').toLowerCase();
    elegirFuente(estado);
    const placa = validarPlaca(req.params.placa);
    const previo = await repo.ultima(estado, placa);
    if (!previo) throw new ErrorApi(404, 'SIN_CONSULTAS', 'No hay consultas guardadas para esta placa. Inicia una con POST /v1/multas/consultas.');
    res.json({ estatus: 'completada', desde_cache: true, ...previo });
  });

  // Errores de la fuente -> formato común
  r.use((e, req, _res, next) => {
    if (e instanceof ErrorFuente) {
      if (STATUS_FUENTE[e.codigo] === 502) console.error(`[${req.id ?? '-'}] [multas] ${e.codigo}: ${e.message}`, e.extra);
      return next(new ErrorApi(STATUS_FUENTE[e.codigo] ?? 422, e.codigo, e.message));
    }
    if (e?.name === 'TimeoutError') return next(new ErrorApi(504, 'TIEMPO_AGOTADO', 'El portal oficial no respondió a tiempo.'));
    next(e);
  });

  return { publico: r, salud: async () => ({ fuentes: Object.keys(fuentes) }) };
}

function respuestaCaptcha(id, captcha, ttl) {
  return {
    estatus: 'requiere_captcha',
    consulta_id: id,
    captcha: { mime: captcha.mime, base64: captcha.base64, data_uri: `data:${captcha.mime};base64,${captcha.base64}` },
    expira_en_segundos: Math.floor(ttl / 1000),
  };
}
