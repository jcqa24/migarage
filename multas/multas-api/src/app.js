import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { crearFuenteCdmx, ErrorFuente } from './fuentes/cdmx.js';
import { TtlStore } from './lib/store.js';

const PLACA_RE = /^[A-Z0-9]{5,8}$/;

export function crearApp({
  fuentes = { cdmx: crearFuenteCdmx() },
  apiKeys = (process.env.API_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean),
  ttlSesionMs = 4 * 60_000, // el CAPTCHA/sesión del portal caduca pronto
  ttlCacheMs = 30 * 60_000, // reutilizar resultado por placa 30 min
  limitePorMinuto = 30,
} = {}) {
  const sesiones = new TtlStore(ttlSesionMs);
  const cache = new TtlStore(ttlCacheMs);
  const cuotas = new TtlStore(60_000);

  const rutas = [
    ['GET', /^\/salud$/, async () => [200, { ok: true, fuentes: Object.keys(fuentes) }]],

    // Paso 1: iniciar consulta por placa
    ['POST', /^\/v1\/multas\/consultas$/, async (_m, body) => {
      const placa = normalizarPlaca(body.placa);
      const estado = (body.estado || 'cdmx').toLowerCase();
      const fuente = fuentes[estado];
      if (!fuente) return [400, err('ESTADO_NO_SOPORTADO', `Estados disponibles: ${Object.keys(fuentes).join(', ')}`)];
      if (!PLACA_RE.test(placa)) return [400, err('PLACA_INVALIDA', 'La placa debe tener de 5 a 8 caracteres alfanuméricos, sin espacios ni guiones.')];

      const enCache = !body.forzar && cache.get(`${estado}:${placa}`);
      if (enCache) return [200, { estatus: 'completada', desde_cache: true, ...enCache }];

      const { estado: st, captcha } = await fuente.iniciar();
      if (!captcha) {
        const res = await terminar(fuente, estado, st, placa, null);
        return [200, { estatus: 'completada', desde_cache: false, ...res }];
      }
      const id = randomUUID();
      sesiones.set(id, { estado, placa, st, intentos: 0 });
      return [202, respuestaCaptcha(id, captcha, ttlSesionMs)];
    }],

    // Paso 2: resolver el CAPTCHA (lo teclea el cliente/colaborador)
    ['POST', /^\/v1\/multas\/consultas\/([0-9a-f-]{36})\/captcha$/, async (m, body) => {
      const id = m[1];
      const s = sesiones.get(id);
      if (!s) return [404, err('CONSULTA_NO_ENCONTRADA', 'La consulta no existe o expiró. Inicia una nueva.')];
      const textoCaptcha = String(body.captcha ?? '').trim();
      if (!textoCaptcha) return [400, err('CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA en "captcha".')];
      const fuente = fuentes[s.estado];
      try {
        const res = await terminar(fuente, s.estado, s.st, s.placa, textoCaptcha);
        sesiones.delete(id);
        return [200, { estatus: 'completada', desde_cache: false, ...res }];
      } catch (e) {
        if (e instanceof ErrorFuente && ['CAPTCHA_INCORRECTO', 'SESION_EXPIRADA'].includes(e.codigo) && s.intentos < 3) {
          // Nueva sesión + nuevo CAPTCHA con el mismo id
          const { estado: st, captcha } = await fuente.iniciar();
          sesiones.set(id, { ...s, st, intentos: s.intentos + 1 });
          return [422, { ...err(e.codigo, e.message), ...respuestaCaptcha(id, captcha, ttlSesionMs) }];
        }
        sesiones.delete(id);
        throw e;
      }
    }],
  ];

  async function terminar(fuente, estado, st, placa, textoCaptcha) {
    const r = await fuente.consultar(st, placa, textoCaptcha);
    const res = { estado, fuente: fuente.nombre, consultado_en: new Date().toISOString(), ...r };
    cache.set(`${estado}:${placa}`, res);
    return res;
  }

  return http.createServer(async (req, res) => {
    const enviar = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    try {
      const url = new URL(req.url, 'http://x');
      // Página de prueba: placa -> imagen CAPTCHA -> resultado
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        const { readFile } = await import('node:fs/promises');
        const pagina = await readFile(new URL('../public/index.html', import.meta.url));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(pagina);
      }
      if (url.pathname !== '/salud') {
        if (apiKeys.length && !apiKeys.includes(req.headers['x-api-key'])) return enviar(401, err('NO_AUTORIZADO', 'API key inválida.'));
        const quien = req.headers['x-api-key'] || req.socket.remoteAddress;
        const n = (cuotas.get(quien) || 0) + 1;
        cuotas.set(quien, n);
        if (n > limitePorMinuto) return enviar(429, err('DEMASIADAS_PETICIONES', 'Límite por minuto excedido.'));
      }
      const ruta = rutas.find(([met, re]) => met === req.method && re.test(url.pathname));
      if (!ruta) return enviar(404, err('NO_ENCONTRADO', 'Ruta no encontrada.'));
      const body = req.method === 'POST' ? await leerJson(req) : {};
      const [code, obj] = await ruta[2](url.pathname.match(ruta[1]), body);
      enviar(code, obj);
    } catch (e) {
      if (e instanceof ErrorFuente) {
        const code = e.codigo === 'PORTAL_NO_DISPONIBLE' ? 502 : e.codigo === 'RESPUESTA_NO_RECONOCIDA' ? 502 : 422;
        console.error(`[fuente] ${e.codigo}: ${e.message}`, e.extra);
        return enviar(code, err(e.codigo, e.message));
      }
      if (e.name === 'TimeoutError') return enviar(504, err('TIEMPO_AGOTADO', 'El portal oficial no respondió a tiempo.'));
      if (e instanceof SyntaxError) return enviar(400, err('JSON_INVALIDO', 'El cuerpo debe ser JSON válido.'));
      console.error(e);
      enviar(500, err('ERROR_INTERNO', 'Error interno.'));
    }
  });
}

function respuestaCaptcha(id, captcha, ttl) {
  return {
    estatus: 'requiere_captcha',
    consulta_id: id,
    captcha: { mime: captcha.mime, base64: captcha.base64, data_uri: `data:${captcha.mime};base64,${captcha.base64}` },
    expira_en_segundos: Math.floor(ttl / 1000),
    siguiente: `POST /v1/multas/consultas/${id}/captcha {"captcha":"..."}`,
  };
}

const normalizarPlaca = (p) => String(p ?? '').toUpperCase().replace(/[\s-]/g, '');
const err = (codigo, mensaje) => ({ error: { codigo, mensaje } });

function leerJson(req) {
  return new Promise((ok, mal) => {
    let d = '';
    req.on('data', (c) => {
      d += c;
      if (d.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        ok(d ? JSON.parse(d) : {});
      } catch (e) {
        mal(e);
      }
    });
    req.on('error', mal);
  });
}
