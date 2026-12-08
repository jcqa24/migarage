// Utilidades de fecha/hora en la zona horaria de CDMX.
// Las fechas se manejan como texto 'YYYY-MM-DD' para no depender de la zona del servidor.

export const ZONA = 'America/Mexico_City';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Fecha y hora actuales en CDMX: { fecha: 'YYYY-MM-DD', hora: 'HH:MM' } */
export function ahoraCdmx(instante = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(instante).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

export function esFechaValida(s) {
  if (!FECHA_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

export const esHoraValida = (s) => HORA_RE.test(s);

export function minutosDelDia(hora) {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

/** 0 = domingo … 6 = sábado */
export function diaSemana(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Qué sábado del mes es (1..5) */
export function numeroSabadoDelMes(fecha) {
  return Math.ceil(Number(fecha.slice(8, 10)) / 7);
}

export const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
