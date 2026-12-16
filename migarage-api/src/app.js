// API de Migarage: un solo servicio con los contextos circulación, verificación, multas y consulta vehicular.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { crearAuthBearer, crearAuthAdmin } from './compartido/infraestructura/http/auth.js';
import { crearLimitador } from './compartido/infraestructura/limite.js';
import { manejadorErrores, rutaNoEncontrada } from './compartido/infraestructura/http/errores.js';

/**
 * @param {object} deps
 * @param {import('./composicion.js').Contextos} deps.contextos  contextos ya armados (ver composicion.js)
 * @param {Function} [deps.saludBd]   async () => void; lanza si la BD no responde
 * @param {Function} [deps.authBearer] middleware de autenticación de la app
 * @param {Function} [deps.authAdmin]  middleware de autenticación de administración
 * @param {number} [deps.peticionesPorMinuto] límite general por usuario
 * @param {boolean} [deps.paginaPrueba] sirve /public (página de prueba de multas)
 */
export function crearApp({
  contextos,
  saludBd = async () => {},
  authBearer = crearAuthBearer(),
  authAdmin = crearAuthAdmin(),
  peticionesPorMinuto = Number(process.env.PETICIONES_POR_MIN ?? 60),
  paginaPrueba = process.env.SERVIR_FRONTEND === 'true' || process.env.NODE_ENV !== 'production',
}) {
  if (!contextos?.consultaVehicular) throw new Error('crearApp requiere los contextos armados (componerContextos en composicion.js).');
  const { circulacion, multas, verificacion, consultaVehicular } = contextos;

  const app = express();
  app.disable('x-powered-by');
  // Detrás de nginx en la misma máquina: confiar solo en el proxy local para req.ip
  app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  app.use((req, res, next) => {
    req.id = req.get('x-request-id') || randomUUID();
    res.set('X-Request-Id', req.id);
    next();
  });
  app.use(express.json({ limit: '50kb' }));

  app.get('/salud', async (_req, res) => {
    await saludBd();
    res.json({ ok: true, circulacion: await circulacion.salud(), multas: await multas.salud() });
  });

  if (paginaPrueba) {
    const indexHtml = fileURLToPath(new URL('../public/index.html', import.meta.url));
    app.get('/', async (_req, res, next) => {
      try {
        const demoToken = String(process.env.DEMO_ACCESS_TOKEN || '').replace(/[&<>"']/g, c => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        })[c]);
        const html = await readFile(indexHtml, 'utf8');
        res.set('Cache-Control', 'no-store').type('html').send(html.replaceAll('__DEMO_ACCESS_TOKEN__', demoToken));
      } catch (error) { next(error); }
    });
    app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  }
  const limiteGeneral = crearLimitador({ max: peticionesPorMinuto, nombre: 'general' });
  app.use('/v1/verificacion', authBearer, limiteGeneral, verificacion.rutas);
  // admin antes que la ruta pública: /v1/circulacion/admin usa X-Admin-Key, no el Bearer
  app.use('/v1/circulacion/admin', authAdmin, circulacion.rutasAdmin);
  app.use('/v1/circulacion', authBearer, limiteGeneral, circulacion.rutasPublicas);
  app.use('/v1/multas/admin', authAdmin, multas.rutasAdmin);
  app.use('/v1/multas', authBearer, limiteGeneral, multas.rutasPublicas);
  app.use('/v1/consulta-vehicular', authBearer, limiteGeneral, consultaVehicular.rutas);

  app.use(rutaNoEncontrada);
  app.use(manejadorErrores);
  return app;
}
