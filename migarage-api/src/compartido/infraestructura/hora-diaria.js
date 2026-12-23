// Cálculo de la hora de las tareas diarias, en la zona de CDMX.
// CDMX no tiene horario de verano desde 2022: el día dura siempre 24 h.
import { ZONA_CDMX } from '../dominio/VigenciaDiaria.js';

const MINUTO_MS = 60_000;
const DIA_MS = 24 * 60 * MINUTO_MS;
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_CDMX, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** La vez más reciente que fueron `minutos` desde medianoche en CDMX. @param {Date} ahora @param {number} minutos */
export function ultimaHora(ahora, minutos) {
  const p = Object.fromEntries(fmt.formatToParts(ahora).map((x) => [x.type, Number(x.value)]));
  const desdeMedianoche = (p.hour * 60 + p.minute) * MINUTO_MS + p.second * 1000 + ahora.getUTCMilliseconds();
  const hoy = ahora.getTime() - desdeMedianoche + minutos * MINUTO_MS;
  return new Date(hoy > ahora.getTime() ? hoy - DIA_MS : hoy);
}

/** @param {Date} ahora @param {number} minutos */
export const siguienteHora = (ahora, minutos) => new Date(ultimaHora(ahora, minutos).getTime() + DIA_MS);
