// Texto del aviso diario de Hoy No Circula. Un solo aviso por cliente, aunque tenga varios autos.

/**
 * Situación de un auto en el día completo (no en la hora en que se manda el aviso).
 * @typedef {object} CirculacionDelDia
 * @property {string} placa
 * @property {boolean} circula
 * @property {{ inicio: string, fin: string }} horario  horario de la restricción
 * @property {string | null} contingencia  fase, si hay contingencia ambiental
 * @property {string | null} suspension    motivo, si el programa está suspendido
 */
/** @typedef {{ titulo: string, cuerpo: string }} Aviso */

const lista = new Intl.ListFormat('es', { type: 'conjunction' });
const fechaLarga = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

/** @param {string} fecha AAAA-MM-DD */
function nombreFecha(fecha) {
  const t = fechaLarga.format(new Date(`${fecha}T00:00:00Z`)).replace(',', '');
  return t[0].toUpperCase() + t.slice(1);
}

/**
 * @param {CirculacionDelDia[]} autos  al menos uno
 * @param {string} fecha AAAA-MM-DD
 * @returns {Aviso}
 */
export function crearAviso(autos, fecha) {
  const placas = (/** @type {CirculacionDelDia[]} */ xs) => lista.format(xs.map((a) => a.placa));
  const no = autos.filter((a) => !a.circula);
  const si = autos.filter((a) => a.circula);
  const { contingencia, suspension } = autos[0]; // son del día, iguales para todos
  const dia = nombreFecha(fecha);

  /** @type {string[]} */
  const partes = [];
  if (no.length) {
    const { inicio, fin } = no[0].horario;
    partes.push(`${dia}: ${placas(no)} no ${no.length > 1 ? 'circulan' : 'circula'} de ${inicio} a ${fin}.`);
    if (si.length) partes.push(`${placas(si)} sí ${si.length > 1 ? 'circulan' : 'circula'}.`);
  } else {
    partes.push(`${dia}: ${placas(si)} ${si.length > 1 ? 'pueden' : 'puede'} circular todo el día.`);
  }
  if (contingencia) partes.push(`Hay contingencia ambiental fase ${contingencia}.`);
  if (suspension) partes.push(`Hoy No Circula está suspendido: ${suspension}.`);

  const titulo = !no.length
    ? `✅ Hoy sí ${si.length > 1 ? 'circulan tus autos' : 'circula tu auto'}`
    : `🚫 Hoy no ${no.length > 1 ? 'circulan' : 'circula'} ${autos.length === 1 ? 'tu auto' : placas(no)}`;
  return { titulo, cuerpo: partes.join(' ') };
}
