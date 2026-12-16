// Objeto de valor: lo que la persona pide consultar de su vehículo, ya validado.
import { Placa } from '../../../compartido/dominio/Placa.js';
import { Holograma } from '../../../compartido/dominio/Holograma.js';
import { EntidadFederativa } from '../../../compartido/dominio/EntidadFederativa.js';
import { TipoVehiculo } from '../../../compartido/dominio/TipoVehiculo.js';
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';

const vacio = (/** @type {unknown} */ v) => v === undefined || v === null || String(v).trim() === '';

export class SolicitudConsulta {
  /**
   * @param {object} d
   * @param {Placa} d.placa
   * @param {Holograma} d.holograma
   * @param {boolean} d.discapacidad
   * @param {EntidadFederativa} d.estadoRegistro  estado que emitió las placas (rige la verificación)
   * @param {EntidadFederativa} d.estadoMultas    estado donde se buscan multas
   * @param {boolean} d.estadoMultasExplicito     la persona eligió el estado de multas (no se tomó del registro)
   * @param {TipoVehiculo} d.tipoVehiculo
   * @param {string | null} d.municipio
   */
  constructor(d) {
    this.placa = d.placa;
    this.holograma = d.holograma;
    this.discapacidad = d.discapacidad;
    this.estadoRegistro = d.estadoRegistro;
    this.estadoMultas = d.estadoMultas;
    this.estadoMultasExplicito = d.estadoMultasExplicito;
    this.tipoVehiculo = d.tipoVehiculo;
    this.municipio = d.municipio;
    Object.freeze(this);
  }

  /**
   * El holograma es obligatorio aquí (en circulación no, si el vehículo está registrado): la consulta
   * vehicular no busca en el padrón. Sin estado de registro se asume CDMX; sin estado de multas, el de registro.
   * @param {{ placa?: unknown, holograma?: unknown, discapacidad?: unknown, estado_registro?: unknown,
   *           estado_multas?: unknown, tipo_vehiculo?: unknown, municipio?: unknown }} entrada
   */
  static crear(entrada) {
    const estadoRegistro = EntidadFederativa.crear(vacio(entrada.estado_registro) ? 'CMX' : entrada.estado_registro);
    const estadoMultasExplicito = !vacio(entrada.estado_multas);
    if (entrada.discapacidad !== undefined && typeof entrada.discapacidad !== 'boolean') {
      throw new ErrorDominio('DISCAPACIDAD_INVALIDA', '"discapacidad" debe ser true o false.');
    }
    return new SolicitudConsulta({
      placa: Placa.crear(entrada.placa),
      holograma: Holograma.crear(entrada.holograma),
      discapacidad: entrada.discapacidad === true,
      estadoRegistro,
      estadoMultas: estadoMultasExplicito ? EntidadFederativa.crear(entrada.estado_multas) : estadoRegistro,
      estadoMultasExplicito,
      tipoVehiculo: TipoVehiculo.crear(vacio(entrada.tipo_vehiculo) ? 'particular' : entrada.tipo_vehiculo),
      municipio: vacio(entrada.municipio) ? null : String(entrada.municipio).trim(),
    });
  }
}
