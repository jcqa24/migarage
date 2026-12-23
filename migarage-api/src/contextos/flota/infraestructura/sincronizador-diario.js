// Adaptador de entrada programado: sincroniza la flota todos los días a la 1:00 de CDMX.
// También corre al arrancar, por si el proceso estaba apagado a esa hora: solo toma los vehículos
// que no se han intentado sincronizar desde la última 1:00, así que reiniciar no repite consultas.
import { siguienteHora, ultimaHora } from '../../../compartido/infraestructura/hora-diaria.js';

export const HORA_SINCRONIZACION = 1;

/** La 1:00 de CDMX más reciente. @param {Date} ahora */
export const ultimaEjecucion = (ahora) => ultimaHora(ahora, HORA_SINCRONIZACION * 60);
/** @param {Date} ahora */
export const siguienteEjecucion = (ahora) => siguienteHora(ahora, HORA_SINCRONIZACION * 60);

/**
 * @param {object} p
 * @param {{ sincronizarTodos: (o: { antesDe: Date }) => Promise<unknown> }} p.casos
 * @param {() => Date} [p.ahora]
 * @param {{ info: Function, error: Function }} [p.bitacora]
 */
export function iniciarSincronizadorDiario({ casos, ahora = () => new Date(), bitacora = console }) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const correr = async () => {
    try {
      bitacora.info('[flota] sincronización terminada', await casos.sincronizarTodos({ antesDe: ultimaEjecucion(ahora()) }));
    } catch (e) {
      bitacora.error('[flota] falló la sincronización', e);
    }
  };
  const programar = () => {
    const t = ahora();
    timer = setTimeout(() => { programar(); void correr(); }, siguienteEjecucion(t).getTime() - t.getTime());
  };
  programar();
  void correr();
  return { detener: () => clearTimeout(timer) };
}
