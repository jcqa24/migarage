// Servicio de dominio: decide qué verificación le toca a un vehículo dentro de los periodos oficiales.

/** @typedef {import('./PeriodoVerificacion.js').PeriodoVerificacion} PeriodoVerificacion */
/** @typedef {import('./PeriodoVerificacion.js').EstatusVerificacion} EstatusVerificacion */

/**
 * @typedef {object} ResultadoVerificacion
 * @property {EstatusVerificacion} estatus
 * @property {string} terminacion
 * @property {{ inicio: string, fin: string } | null} periodo
 * @property {string | null} tipoPrograma
 * @property {string | null} fuente
 * @property {string | null} mensaje
 */

/**
 * Con varios periodos en el año (uno por semestre) elige el vigente o el próximo según `hoy`;
 * si ya pasaron todos, el último. Sin `hoy`, el primero del año.
 * @param {PeriodoVerificacion[]} lista @param {string | undefined} hoy AAAA-MM-DD
 */
function elegirPeriodo(lista, hoy) {
  const ordenados = [...lista].sort((a, b) => (a.inicio ?? '').localeCompare(b.inicio ?? ''));
  if (!hoy) return ordenados[0];
  return ordenados.find((p) => p.fin !== null && p.fin >= hoy) ?? ordenados.at(-1);
}

/**
 * Un periodo de un municipio gana sobre uno estatal. Sin periodo aplicable el resultado es
 * 'pendiente': la falta de datos nunca se interpreta como exención ni produce fechas.
 * @param {readonly PeriodoVerificacion[]} periodos
 * @param {{ entidad: string, anio: number, tipoVehiculo: string, terminacion: string, municipio: string | null, hoy?: string }} criterios
 * @returns {ResultadoVerificacion}
 */
export function determinarVerificacion(periodos, criterios) {
  const aplicables = periodos.filter((p) => p.aplicaA(criterios));
  const municipales = aplicables.filter((p) => p.municipio !== null);
  const periodo = elegirPeriodo(municipales.length ? municipales : aplicables, criterios.hoy);
  if (!periodo) {
    return Object.freeze({
      estatus: 'pendiente', terminacion: criterios.terminacion, periodo: null, tipoPrograma: null, fuente: null,
      mensaje: `No hay un periodo ${criterios.anio} cargado y validado para estos criterios. Esto no significa que el vehículo esté exento.`,
    });
  }
  return Object.freeze({
    estatus: periodo.estatus,
    terminacion: criterios.terminacion,
    periodo: periodo.inicio && periodo.fin ? Object.freeze({ inicio: periodo.inicio, fin: periodo.fin }) : null,
    tipoPrograma: periodo.tipoPrograma,
    fuente: periodo.fuente,
    mensaje: periodo.mensaje,
  });
}
