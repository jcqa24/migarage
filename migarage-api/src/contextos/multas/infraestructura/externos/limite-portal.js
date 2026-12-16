// Decorador de FuenteInteractiva: limita las peticiones simultáneas al portal oficial en todo el
// servicio, para no saturarlo. Las demás esperan en fila (SERVICIO_OCUPADO si tardan demasiado).
import { crearSemaforo } from '../../../../compartido/infraestructura/limite.js';

/**
 * @param {import('../../aplicacion/puertos.js').FuenteInteractiva} fuente
 * @param {number} maxConcurrentes
 * @returns {import('../../aplicacion/puertos.js').FuenteInteractiva}
 */
export function conLimiteDeConcurrencia(fuente, maxConcurrentes) {
  const turno = crearSemaforo(maxConcurrentes);
  return {
    tipo: fuente.tipo,
    nombre: fuente.nombre,
    iniciar: () => turno(() => fuente.iniciar()),
    consultar: (sesion, placa, captcha) => turno(() => fuente.consultar(sesion, placa, captcha)),
  };
}
