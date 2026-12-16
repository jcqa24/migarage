// Autenticación:
//  - Consultas: Bearer token (JWT) emitido por la app. Se valida con JWT_SECRET (HS256)
//    o JWT_PUBLIC_KEY (RS256/ES256). Opcionales: JWT_ISSUER, JWT_AUDIENCE.
//  - Administración (vehículos, contingencias, suspensiones, reglas): encabezado X-Admin-Key.
import jwt from 'jsonwebtoken';
import { timingSafeEqual } from 'node:crypto';

const err = (codigo, mensaje) => ({ error: { codigo, mensaje } });

export function crearAuthBearer({
  secreto = process.env.JWT_SECRET,
  clavePublica = process.env.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n'), // en .env la llave va en una línea con \n literales
  issuer = process.env.JWT_ISSUER || undefined,
  audience = process.env.JWT_AUDIENCE || undefined,
  produccion = process.env.NODE_ENV === 'production',
} = {}) {
  const clave = clavePublica || secreto;
  if (!clave) {
    // En producción no se permite arrancar sin clave. En desarrollo las consultas quedan abiertas.
    if (produccion) throw new Error('[auth] Falta JWT_SECRET o JWT_PUBLIC_KEY (obligatorio con NODE_ENV=production).');
    console.warn('[auth] JWT_SECRET/JWT_PUBLIC_KEY no configurados: /v1/circulacion, /v1/verificacion, /v1/multas y /v1/consulta-vehicular sin autenticación (solo desarrollo).');
    return (_req, _res, next) => next();
  }
  const algorithms = clavePublica ? ['RS256', 'ES256'] : ['HS256'];

  return (req, res, next) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
    if (!m) return res.status(401).json(err('NO_AUTORIZADO', 'Falta el encabezado Authorization: Bearer <token>.'));
    try {
      req.usuario = jwt.verify(m[1], clave, { algorithms, issuer, audience });
      next();
    } catch (e) {
      const codigo = e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRADO' : 'TOKEN_INVALIDO';
      res.status(401).json(err(codigo, 'El token no es válido o ya expiró.'));
    }
  };
}

export function crearAuthAdmin(claves = (process.env.ADMIN_API_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
  const bufs = claves.map((k) => Buffer.from(k));
  return (req, res, next) => {
    const dada = Buffer.from(req.get('x-admin-key') || '');
    const ok = bufs.some((b) => b.length === dada.length && timingSafeEqual(b, dada));
    if (!ok) return res.status(401).json(err('NO_AUTORIZADO', 'Falta o es inválido el encabezado X-Admin-Key.'));
    next();
  };
}
