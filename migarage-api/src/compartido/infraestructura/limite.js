import { TtlStore } from './ttl-store.js';
import { ErrorApi } from './http/errores.js';

/** Identidad para límites: el `sub` del JWT o, sin autenticación (solo dev), la IP. */
export const quien = (req) => (req.usuario?.sub != null ? `u:${req.usuario.sub}` : `ip:${req.ip}`);

/** Límite de peticiones por ventana fija, por usuario. */
export function crearLimitador({ max, ventanaMs = 60_000, nombre = 'general', mensaje = 'Límite de peticiones excedido. Intenta en un momento.' }) {
  const cuentas = new TtlStore(ventanaMs);
  return (req, res, next) => {
    if (!max) return next();
    const k = `${nombre}:${quien(req)}`;
    const n = (cuentas.get(k) ?? 0) + 1;
    // Se conserva la expiración de la ventana original
    if (n === 1) cuentas.set(k, n);
    else cuentas.actualizar(k, n);
    if (n > max) {
      res.set('Retry-After', String(Math.ceil(ventanaMs / 1000)));
      return next(new ErrorApi(429, 'DEMASIADAS_PETICIONES', mensaje));
    }
    next();
  };
}

/** Limita cuántas tareas corren a la vez (p. ej. peticiones al portal oficial). Las demás esperan en fila. */
export function crearSemaforo(maximo, { esperaMaxMs = 30_000 } = {}) {
  let activos = 0;
  const fila = [];
  const liberar = () => {
    activos--;
    const sig = fila.shift();
    if (sig) sig();
  };
  return async function correr(fn) {
    if (activos >= maximo) {
      await new Promise((ok, mal) => {
        const t = setTimeout(() => {
          fila.splice(fila.indexOf(entrar), 1);
          mal(new ErrorApi(503, 'SERVICIO_OCUPADO', 'Hay muchas consultas en curso. Intenta en un momento.'));
        }, esperaMaxMs);
        const entrar = () => { clearTimeout(t); ok(); };
        fila.push(entrar);
      });
    }
    activos++;
    try {
      return await fn();
    } finally {
      liberar();
    }
  };
}
