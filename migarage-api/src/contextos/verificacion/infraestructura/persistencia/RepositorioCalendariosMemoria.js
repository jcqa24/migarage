import { PeriodoVerificacion } from '../../dominio/PeriodoVerificacion.js';
import { PERIODOS_2026 } from './calendarios-2026.js';
import { PERIODOS_2027, ENTIDADES_SOPORTADAS } from './calendarios-2027.js';

/** @typedef {import('../../aplicacion/puertos.js').RepositorioCalendarios} RepositorioCalendarios */

/**
 * Adaptador en memoria del puerto RepositorioCalendarios.
 * Valida todos los periodos al crearse: un dato mal cargado detiene el arranque en lugar de responder mal.
 * @implements {RepositorioCalendarios}
 */
export class RepositorioCalendariosMemoria {
  /** @type {PeriodoVerificacion[]} */ #periodos;
  /** @type {string[]} */ #entidades;

  /**
   * @param {{ periodos?: import('../../dominio/PeriodoVerificacion.js').DatosPeriodo[], entidades?: string[] }} [datos]
   */
  constructor({ periodos = [...PERIODOS_2026, ...PERIODOS_2027], entidades = ENTIDADES_SOPORTADAS } = {}) {
    this.#periodos = periodos.map((p) => new PeriodoVerificacion(p));
    this.#entidades = [...entidades];
  }

  async entidadesSoportadas() { return [...this.#entidades]; }

  /** @param {string} entidad @param {number} anio */
  async periodosDe(entidad, anio) {
    return this.#periodos.filter((p) => p.entidad === entidad && p.anio === anio);
  }
}
