// Fechas y horas del programa Hoy No Circula, siempre en la zona de CDMX.
// Las fechas se manejan como texto 'AAAA-MM-DD' para no depender de la zona del servidor.
// El reloj (qué hora es ahora) no vive aquí: es un puerto que implementa la infraestructura.

export const ZONA = 'America/Mexico_City';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** @param {string} s */
export function esFechaValida(s) {
  if (!FECHA_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** @param {string} s */
export const esHoraValida = (s) => HORA_RE.test(s);

/** @param {string} hora HH:MM */
export function minutosDelDia(hora) {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
}

/** 0 = domingo … 6 = sábado @param {string} fecha */
export function diaSemana(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** @param {string} fecha @param {number} n */
export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Qué sábado del mes es (1..5) @param {string} fecha */
export function numeroSabadoDelMes(fecha) {
  return Math.ceil(Number(fecha.slice(8, 10)) / 7);
}

export const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
