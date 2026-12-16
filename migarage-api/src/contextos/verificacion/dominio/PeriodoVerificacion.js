import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { TIPOS_VEHICULO } from '../../../compartido/dominio/TipoVehiculo.js';

/** @typedef {'programada' | 'exento' | 'voluntaria' | 'pendiente' | 'no_aplica' | 'desconocido'} EstatusVerificacion */

/** @type {readonly EstatusVerificacion[]} */
export const ESTATUS_VERIFICACION = Object.freeze(['programada', 'exento', 'voluntaria', 'pendiente', 'no_aplica', 'desconocido']);

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const TERMINACIONES = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '*']);

/**
 * @typedef {object} DatosPeriodo
 * @property {string} entidad          clave ISO del estado, p. ej. 'CMX'
 * @property {number} anio
 * @property {string[]} tiposVehiculo  valores de TipoVehiculo
 * @property {string[]} terminaciones  dígitos '0'..'9' o '*' para todas
 * @property {EstatusVerificacion} estatus
 * @property {string | null} [municipio] null: aplica a todo el estado
 * @property {string | null} [inicio]  AAAA-MM-DD
 * @property {string | null} [fin]     AAAA-MM-DD
 * @property {string | null} [tipoPrograma]
 * @property {string} fuente           publicación oficial que respalda el periodo (obligatoria)
 * @property {string | null} [mensaje]
 */

// Entidad: un periodo oficial de verificación. Solo se crea si está respaldado por una fuente,
// para que nunca se publique una fecha inventada.
export class PeriodoVerificacion {
  /** @param {DatosPeriodo} d */
  constructor(d) {
    const falla = (detalle) => { throw new ErrorDominio('PERIODO_INVALIDO', `Periodo de verificación inválido: ${detalle}.`); };
    if (!/^[A-Z]{3}$/.test(d.entidad ?? '')) falla('entidad');
    if (!Number.isInteger(d.anio)) falla('anio');
    if (!d.tiposVehiculo?.length || !d.tiposVehiculo.every((t) => TIPOS_VEHICULO.includes(/** @type {any} */ (t)))) falla('tiposVehiculo');
    if (!d.terminaciones?.length || !d.terminaciones.every((t) => TERMINACIONES.has(t))) falla('terminaciones');
    if (!ESTATUS_VERIFICACION.includes(d.estatus)) falla('estatus');
    if (!String(d.fuente ?? '').trim()) falla('falta la fuente oficial');
    for (const f of [d.inicio, d.fin]) if (f != null && !FECHA.test(f)) falla('fechas en formato AAAA-MM-DD');
    if (d.estatus === 'programada' && (!d.inicio || !d.fin)) falla('un periodo programado necesita inicio y fin');
    if (d.inicio && d.fin && d.inicio > d.fin) falla('inicio posterior a fin');

    this.entidad = d.entidad;
    this.anio = d.anio;
    this.tiposVehiculo = Object.freeze([...d.tiposVehiculo]);
    this.terminaciones = Object.freeze([...d.terminaciones]);
    this.municipio = d.municipio ?? null;
    this.estatus = d.estatus;
    this.inicio = d.inicio ?? null;
    this.fin = d.fin ?? null;
    this.tipoPrograma = d.tipoPrograma ?? null;
    this.fuente = d.fuente;
    this.mensaje = d.mensaje ?? null;
    Object.freeze(this);
  }

  /**
   * @param {{ entidad: string, anio: number, tipoVehiculo: string, terminacion: string, municipio: string | null }} c
   */
  aplicaA(c) {
    return this.entidad === c.entidad && this.anio === c.anio
      && this.tiposVehiculo.includes(c.tipoVehiculo)
      && (this.municipio === null || this.municipio === c.municipio)
      && (this.terminaciones.includes('*') || this.terminaciones.includes(c.terminacion));
  }
}
