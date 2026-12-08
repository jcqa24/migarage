// Consulta la fuente periódicamente y registra/retira contingencias "automaticas".
import { ahoraCdmx, sumarDias, minutosDelDia } from '../tiempo.js';
import { restriccionesPorFase } from '../reglas.js';

/** Fecha a la que aplica un comunicado: el día siguiente, salvo de madrugada (antes de 05:00). */
export function fechaObjetivo({ fecha, hora }) {
  return minutosDelDia(hora) < 5 * 60 ? fecha : sumarDias(fecha, 1);
}

export async function sincronizarContingencia({ fuente, repo, ahora = ahoraCdmx(), log = console }) {
  const lectura = await fuente.leer();
  const fecha = fechaObjetivo(ahora);

  if (lectura.estado === 'activa') {
    const reglas = await repo.obtenerReglas();
    const c = {
      fecha,
      fase: lectura.fase,
      restricciones: restriccionesPorFase(reglas, fecha, lectura.fase, { paridad: lectura.paridad }),
      fuente: 'automatica',
      notas: `Detectada automáticamente en ${fuente.url}${lectura.paridad ? '' : ' (paridad no detectada, se asumió impar)'}`,
    };
    const guardada = await repo.guardarContingencia(c, { respetarManual: true });
    log.info?.(`[contingencia] Fase ${lectura.fase} para ${fecha}${guardada ? '' : ' (ya existe manual, no se modificó)'}`);
  } else if (lectura.estado === 'suspendida') {
    // Retira lo automático de hoy (si aún es horario) y mañana; lo manual no se toca.
    for (const f of [ahora.fecha, fecha]) await repo.eliminarContingencia(f, { soloFuente: 'automatica' });
    log.info?.('[contingencia] Suspendida según la fuente');
  }
  return { ...lectura, fecha };
}

export function iniciarMonitor({ fuente, repo, intervaloMin = Number(process.env.CONTINGENCIA_INTERVALO_MIN || 15), log = console }) {
  if (!fuente) {
    log.warn?.('[contingencia] CONTINGENCIA_URL no configurada: solo registro manual.');
    return { detener() {} };
  }
  const correr = () => sincronizarContingencia({ fuente, repo, log }).catch((e) => log.error?.(`[contingencia] ${e.message}`));
  correr();
  const id = setInterval(correr, intervaloMin * 60_000);
  id.unref();
  return { detener: () => clearInterval(id) };
}
