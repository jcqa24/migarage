// API de Migarage: un solo servicio con los contextos circulación, verificación, multas y consulta vehicular.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { crearAuthBearer, crearAuthAdmin } from './comun/auth.js';
import { crearLimitador } from './comun/limite.js';
import { manejadorErrores, rutaNoEncontrada } from './comun/errores.js';
import { crearModuloVerificacion } from './contextos/verificacion/infraestructura/modulo.js';
import { crearModuloConsultaVehicular } from './contextos/consulta-vehicular/infraestructura/modulo.js';

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./contextos/circulacion/infraestructura/modulo.js').crearModuloCirculacion>} deps.circulacion
 *                                    módulo ya ensamblado (server.js también usa sus casos para el monitor)
 * @param {ReturnType<typeof import('./contextos/multas/infraestructura/modulo.js').crearModuloMultas>} deps.multas  módulo ya ensamblado
 * @param {object} [deps.verificacion] dependencias de crearModuloVerificacion ({ repositorio, anio })
 * @param {Function} [deps.saludBd]   async () => void; lanza si la BD no responde
 * @param {Function} [deps.authBearer] middleware de autenticación de la app
 * @param {Function} [deps.authAdmin]  middleware de autenticación de administración
 * @param {number} [deps.peticionesPorMinuto] límite general por usuario
 * @param {boolean} [deps.paginaPrueba] sirve /public (página de prueba de multas)
 */
export function crearApp({
  circulacion,
  multas,
  verificacion: depsVerificacion = {},
  saludBd = async () => {},
  authBearer = crearAuthBearer(),
  authAdmin = crearAuthAdmin(),
  peticionesPorMinuto = Number(process.env.PETICIONES_POR_MIN ?? 60),
  paginaPrueba = process.env.SERVIR_FRONTEND === 'true' || process.env.NODE_ENV !== 'production',
}) {
  if (!circulacion?.rutasPublicas) throw new Error('crearApp requiere el módulo de circulación (crearModuloCirculacion).');
  if (!multas?.rutasPublicas) throw new Error('crearApp requiere el módulo de multas (crearModuloMultas).');
  const verificacion = crearModuloVerificacion(depsVerificacion);
  const consultaVehicular = crearModuloConsultaVehicular({ circulacion, multas, verificacion });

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
