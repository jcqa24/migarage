import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { EntidadFederativa } from '../../../compartido/dominio/EntidadFederativa.js';
import { Placa } from '../../../compartido/dominio/Placa.js';
import { TipoVehiculo } from '../../../compartido/dominio/TipoVehiculo.js';
import { determinarVerificacion } from '../dominio/calendario.js';

/** @typedef {import('./puertos.js').RepositorioCalendarios} RepositorioCalendarios */
/** @typedef {import('../dominio/calendario.js').ResultadoVerificacion} ResultadoVerificacion */

/**
 * @typedef {object} SolicitudCalendario  datos tal como llegan del adaptador de entrada
 * @property {unknown} estado        clave del estado de registro, p. ej. 'CMX'
 * @property {unknown} placa
 * @property {unknown} tipoVehiculo
 * @property {unknown} [municipio]
 */

/**
 * @typedef {object} RespuestaCalendario
 * @property {EntidadFederativa} entidad
 * @property {Placa} placa
 * @property {TipoVehiculo} tipoVehiculo
 * @property {string | null} municipio
 * @property {number} anio
 * @property {ResultadoVerificacion} verificacion
 */

/** @param {unknown} valor @returns {string | null} */
function municipioDe(valor) {
  if (valor == null) return null;
  const m = String(valor).trim();
  if (!m) return null;
  if (m.length < 2 || m.length > 120) throw new ErrorDominio('MUNICIPIO_INVALIDO', 'El municipio debe tener entre 2 y 120 caracteres.');
  return m;
}

/** Fecha AAAA-MM-DD en la Ciudad de México. @param {Date} d */
const fechaCdmx = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

/**
 * @param {{ repositorio: RepositorioCalendarios, anio: number, ahora?: () => Date }} deps
 *   ahora: decide qué semestre se muestra cuando hay más de un periodo en el año
 */
export function crearCasosVerificacion({ repositorio, anio, ahora = () => new Date() }) {
  /** @param {EntidadFederativa} entidad */
  async function exigirSoportada(entidad) {
    if (!(await repositorio.entidadesSoportadas()).includes(entidad.clave)) {
      throw new ErrorDominio('ESTADO_NO_SOPORTADO', `Todavía no hay calendario de verificación para ${entidad.nombre}.`);
    }
  }

  return {
    /** Estados con calendario disponible. @returns {Promise<EntidadFederativa[]>} */
    async listarEstados() {
      return (await repositorio.entidadesSoportadas()).map((c) => EntidadFederativa.crear(c));
    },

    /**
     * Cuándo le toca verificar a un vehículo según su estado de registro.
     * @param {SolicitudCalendario} s
     * @returns {Promise<RespuestaCalendario>}
     */
    async consultarCalendario(s) {
      const entidad = EntidadFederativa.crear(s.estado);
      const placa = Placa.crear(s.placa);
      const tipoVehiculo = TipoVehiculo.crear(s.tipoVehiculo);
      const municipio = municipioDe(s.municipio);
      await exigirSoportada(entidad);
      const periodos = await repositorio.periodosDe(entidad.clave, anio);
      const verificacion = determinarVerificacion(periodos, {
        entidad: entidad.clave, anio, tipoVehiculo: tipoVehiculo.valor, terminacion: placa.terminacion, municipio, hoy: fechaCdmx(ahora()),
      });
      return { entidad, placa, tipoVehiculo, municipio, anio, verificacion };
    },
  };
}
