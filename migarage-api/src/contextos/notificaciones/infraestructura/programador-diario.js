// Adaptador de entrada programado: manda el aviso de circulación todos los días a la hora configurada (CDMX).
import { siguienteHora, ultimaHora } from '../../../compartido/infraestructura/hora-diaria.js';

export const HORA_AVISO = '06:00';
/** Si el servidor estaba apagado a la hora del aviso, se manda al arrancar solo si no han pasado más de 3 horas. */
const TOLERANCIA_MS = 3 * 3_600_000;

/** @param {string} hora HH:MM @returns {number} minutos desde medianoche */
export function minutosDe(hora) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!m) throw new Error(`[notificaciones] NOTIFICACION_CIRCULACION_HORA debe tener formato HH:MM (24 h): "${hora}".`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * @param {object} p
 * @param {Pick<ReturnType<typeof import('../aplicacion/casos-de-uso.js').crearCasosNotificaciones>, 'activas' | 'enviarCirculacion'>} p.casos
 * @param {string} [p.hora]
 * @param {() => Date} [p.ahora]
 * @param {{ info: Function, error: Function }} [p.bitacora]
 */
export function iniciarAvisoDiario({ casos, hora = process.env.NOTIFICACION_CIRCULACION_HORA || HORA_AVISO, ahora = () => new Date(), bitacora = console }) {
  const minutos = minutosDe(hora);
  if (!casos.activas()) {
    bitacora.info('[notificaciones] push desactivado (PUSH_NOTIFICACIONES_ACTIVAS): no se envía el aviso diario.');
    return { detener: () => {} };
  }
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const correr = async () => {
    try {
      bitacora.info('[notificaciones] aviso de circulación enviado', await casos.enviarCirculacion());
    } catch (e) {
      bitacora.error('[notificaciones] falló el aviso de circulación', e);
    }
  };
  const programar = () => {
    const t = ahora();
    timer = setTimeout(() => { programar(); void correr(); }, siguienteHora(t, minutos).getTime() - t.getTime());
  };
  programar();
  const t = ahora();
  if (t.getTime() - ultimaHora(t, minutos).getTime() < TOLERANCIA_MS) void correr();
  return { detener: () => clearTimeout(timer) };
}
