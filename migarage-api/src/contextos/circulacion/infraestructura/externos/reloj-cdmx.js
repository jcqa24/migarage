// Adaptador del puerto Reloj: fecha y hora actuales en la zona de CDMX.
import { ZONA } from '../../dominio/fechas.js';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** @returns {{ fecha: string, hora: string }} fecha 'AAAA-MM-DD' y hora 'HH:MM' */
export function ahoraCdmx(instante = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(instante).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
