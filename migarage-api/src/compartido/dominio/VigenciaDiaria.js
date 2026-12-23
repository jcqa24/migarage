// Política única de reutilización de consultas a fuentes externas (portal SAF, proveedor REPUVE):
// un resultado confirmado vale durante el día calendario de CDMX en que se obtuvo.
// A partir de medianoche (hora de CDMX) la siguiente petición vuelve a consultar la fuente.
// Así cada placa se consulta como máximo una vez al día, sin importar cuántas peticiones lleguen.

export const ZONA_CDMX = 'America/Mexico_City';

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_CDMX, year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Fecha calendario en CDMX de un instante.
 * @param {Date | string} instante  Date o ISO 8601
 * @returns {string} 'AAAA-MM-DD'
 */
export function fechaCdmx(instante) {
  const d = instante instanceof Date ? instante : new Date(instante);
  if (Number.isNaN(d.getTime())) return '';
  return fmt.format(d);
}

/**
 * ¿Sigue vigente un resultado obtenido en `obtenidoEn`? Solo si es del mismo día de CDMX que `ahora`.
 * @param {Date | string | null | undefined} obtenidoEn
 * @param {Date} ahora
 */
export function vigenteHoy(obtenidoEn, ahora) {
  if (obtenidoEn == null) return false;
  const dia = fechaCdmx(obtenidoEn);
  return dia !== '' && dia === fechaCdmx(ahora);
}
