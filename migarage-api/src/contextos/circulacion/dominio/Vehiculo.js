import { Placa } from '../../../compartido/dominio/Placa.js';
import { Holograma } from '../../../compartido/dominio/Holograma.js';

// Entidad: el vehículo tal como lo evalúa el Hoy No Circula. Su identidad es la placa.
export class Vehiculo {
  /**
   * @param {{ placa: Placa, holograma: Holograma, discapacidad?: boolean }} datos
   */
  constructor({ placa, holograma, discapacidad = false }) {
    if (!(placa instanceof Placa) || !(holograma instanceof Holograma)) throw new TypeError('Vehiculo requiere Placa y Holograma.');
    this.placa = placa;
    this.holograma = holograma;
    this.discapacidad = Boolean(discapacidad);
    Object.freeze(this);
  }

  /**
   * Construye el vehículo a partir de datos sin validar.
   * @param {{ placa: unknown, holograma: unknown, discapacidad?: unknown }} d
   */
  static crear(d) {
    return new Vehiculo({
      placa: Placa.crear(d.placa),
      holograma: Holograma.crear(d.holograma),
      discapacidad: d.discapacidad === true || d.discapacidad === 'true',
    });
  }

  /** Último dígito de la placa como número (0..9): define engomado, día y paridad. */
  get terminacion() { return Number(this.placa.terminacion); }
}
