import express from 'express';
import { ErrorApi } from '../../comun/errores.js';
import { normalizarPlaca } from '../../comun/placa.js';

const HOLOGRAMAS = new Set(['00', '0', '1', '2', 'exento']);
const PLACA_RE = /^[A-Z0-9]{5,8}$/;

export function crearModuloConsultaGeneral({
  fetchImpl = globalThis.fetch,
  baseMigarage = process.env.MIGARAGE_INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 3006}`,
  baseVerificacion = baseMigarage,
  timeoutMs = Number(process.env.CONSULTA_GENERAL_TIMEOUT_MS || 25_000),
} = {}) {
  const router = express.Router();
  async function consultar(url, { method = 'GET', token, body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = token;
      const response = await fetchImpl(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
      let data;
      try { data = await response.json(); } catch { data = null; }
      if (!response.ok && response.status !== 202) {
        const error = data?.error;
        throw Object.assign(new Error(error?.mensaje || data?.error || 'El servicio rechazó la consulta.'), {
          status: response.status, codigo: error?.codigo || 'SERVICIO_NO_DISPONIBLE', body: data,
        });
      }
      return { httpStatus: response.status, data };
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('El servicio excedió el tiempo de espera.'), { codigo: 'TIEMPO_AGOTADO' });
      throw e;
    } finally { clearTimeout(timer); }
  }
  const resumenError = e => ({ estado: 'no_disponible', error: { codigo: e.codigo || 'SERVICIO_NO_DISPONIBLE', mensaje: e.message || 'No se pudo consultar el servicio.' } });

  router.get('/estados', async (req, res) => {
    try {
      const result = await consultar(`${baseVerificacion.replace(/\/$/, '')}/v1/verificacion/estados`, { token: req.get('authorization') || undefined });
      res.json(result.data);
    } catch (e) {
      res.status(502).json({ error: { codigo: e.codigo || 'CALENDARIO_NO_DISPONIBLE', mensaje: e.message } });
    }
  });

  router.post('/placa', async (req, res) => {
    const b = req.body ?? {};
    const placa = normalizarPlaca(b.placa);
    if (!placa) throw new ErrorApi(400, 'PLACA_REQUERIDA', 'Envía "placa".');
    if (!PLACA_RE.test(placa) || !/\d/.test(placa)) throw new ErrorApi(400, 'PLACA_INVALIDA', 'La placa debe tener de 5 a 8 caracteres alfanuméricos e incluir un dígito.');
    if (!HOLOGRAMAS.has(String(b.holograma ?? ''))) throw new ErrorApi(422, 'HOLOGRAMA_REQUERIDO', 'Envía "holograma": "00" | "0" | "1" | "2" | "exento".');
    const estado = String(b.estado_registro || 'CMX').toUpperCase();
    if (estado !== 'CMX') throw new ErrorApi(400, 'ESTADO_NO_SOPORTADO', 'Por ahora solo está habilitada Ciudad de México (CMX).');
    const tipoVehiculo = String(b.tipo_vehiculo || 'particular');
    if (!['particular', 'transporte_publico', 'carga'].includes(tipoVehiculo)) throw new ErrorApi(400, 'TIPO_VEHICULO_INVALIDO', 'tipo_vehiculo debe ser particular, transporte_publico o carga.');
    const token = req.get('authorization') || undefined;
    const api = baseMigarage.replace(/\/$/, '');
    const ver = baseVerificacion.replace(/\/$/, '');
    const estadoMultas = String(b.estado_multas || estado).toUpperCase();
    if (estadoMultas !== 'CMX') throw new ErrorApi(400, 'ESTADO_NO_SOPORTADO', 'Por ahora solo está habilitada la consulta de multas de Ciudad de México (CMX).');
    const qs = new URLSearchParams({ estado, placa, tipo_vehiculo: tipoVehiculo });
    if (b.municipio) qs.set('municipio', String(b.municipio));
    const consultaMultas = () => {
      return consultar(`${api}/v1/multas/consultas`, { method: 'POST', token, body: { placa, estado: 'cdmx' } })
        .then(x => ({ estado: x.httpStatus === 202 ? 'requiere_captcha' : 'consultado', datos: x.data }))
        .catch(resumenError);
    };
    const [circulacion, dias, multas, verificacion] = await Promise.all([
      consultar(`${api}/v1/circulacion/consultas`, { method: 'POST', token, body: { placa, holograma: String(b.holograma), discapacidad: b.discapacidad === true } }).then(x => ({ estado: 'consultado', datos: x.data })).catch(resumenError),
      consultar(`${api}/v1/circulacion/dias-no-circula`, { method: 'POST', token, body: { placa, holograma: String(b.holograma), discapacidad: b.discapacidad === true, dias: 30 } }).then(x => ({ estado: 'consultado', datos: x.data })).catch(resumenError),
      consultaMultas(),
      consultar(`${ver}/v1/verificacion/calendario?${qs}`, { token }).then(x => ({ estado: 'consultado', datos: x.data })).catch(resumenError),
    ]);
    const tenencia = multas.estado === 'consultado' && multas.datos?.tenencia
      ? { estado: 'incluida_en_multas', resultado: multas.datos.tenencia }
      : { estado: 'sin_fuente', mensaje: 'No hay una API independiente de tenencias; se muestra solo si el servicio de multas incluye el dato.' };
    const servicios = { circulacion, dias_no_circula: dias, multas, verificacion, tenencia };
    const multasCompletas = multas.estado === 'consultado'
      && (!multas.datos?.coverage || multas.datos.coverage === 'complete');
    const fallos = [circulacion, dias, verificacion].filter(x => x.estado === 'no_disponible').length
      + (multasCompletas ? 0 : 1);
    res.status(fallos === 4 ? 503 : 200).json({ placa, consultado_en: new Date().toISOString(), estado_general: fallos === 0 ? 'completo' : fallos === 4 ? 'no_disponible' : 'parcial', servicios });
  });

  router.post('/multas/:consulta_id/captcha', async (req, res) => {
    const id = String(req.params.consulta_id || ''), captcha = String(req.body?.captcha || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ErrorApi(400, 'CONSULTA_ID_INVALIDO', 'El identificador de consulta no es válido.');
    if (!captcha) throw new ErrorApi(400, 'CAPTCHA_REQUERIDO', 'Envía el texto del CAPTCHA.');
    try {
      const result = await consultar(`${baseMigarage.replace(/\/$/, '')}/v1/multas/consultas/${encodeURIComponent(id)}/captcha`, { method: 'POST', token: req.get('authorization') || undefined, body: { captcha } });
      res.status(result.httpStatus).json(result.data);
    } catch (e) {
      if (e.status) return res.status(e.status).json(e.body || { error: { codigo: e.codigo, mensaje: e.message } });
      throw e;
    }
  });
  return router;
}
