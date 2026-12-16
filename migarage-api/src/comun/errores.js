// Errores con el formato único de la API: { error: { codigo, mensaje } }
import { ErrorDominio } from '../compartido/dominio/ErrorDominio.js';
import { estadoHttpDe } from '../compartido/infraestructura/http/estado-http.js';

export class ErrorApi extends Error {
  constructor(status, codigo, mensaje, extra = undefined) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.extra = extra; // campos adicionales que se agregan a la respuesta (p. ej. un CAPTCHA nuevo)
  }
}

export const cuerpoError = (codigo, mensaje) => ({ error: { codigo, mensaje } });

export function rutaNoEncontrada(_req, res) {
  res.status(404).json(cuerpoError('RUTA_NO_ENCONTRADA', 'Ruta no encontrada.'));
}

// Cada módulo convierte sus errores propios a ErrorApi antes de llegar aquí.
// eslint-disable-next-line no-unused-vars
export function manejadorErrores(e, req, res, _next) {
  if (e instanceof ErrorApi) return res.status(e.status).json({ ...e.extra, ...cuerpoError(e.codigo, e.message) });
  if (e instanceof ErrorDominio) {
    const status = estadoHttpDe(e.codigo);
    if (status >= 500) console.error(`[${req.id ?? '-'}] ${e.codigo}: ${e.message}`);
    // Un 500 es un error nuestro: no se expone su mensaje. Los 502/504 explican qué falló afuera.
    if (status === 500) return res.status(500).json(cuerpoError('ERROR_INTERNO', 'Error interno.'));
    return res.status(status).json({ ...e.detalle, ...cuerpoError(e.codigo, e.message) });
  }
  if (e.type === 'entity.parse.failed') return res.status(400).json(cuerpoError('JSON_INVALIDO', 'El cuerpo no es JSON válido.'));
  if (e.type === 'entity.too.large') return res.status(413).json(cuerpoError('CUERPO_DEMASIADO_GRANDE', 'El cuerpo es demasiado grande.'));
  console.error(`[${req.id ?? '-'}]`, e);
  res.status(500).json(cuerpoError('ERROR_INTERNO', 'Error interno.'));
}
