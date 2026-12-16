// Casos de uso del contexto de circulación: Hoy No Circula, contingencias, suspensiones y reglas.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { Placa } from '../../../compartido/dominio/Placa.js';
import { Holograma } from '../../../compartido/dominio/Holograma.js';
import { Vehiculo } from '../dominio/Vehiculo.js';
import { esFechaValida, esHoraValida, sumarDias, diaSemana, NOMBRE_DIA, ZONA } from '../dominio/fechas.js';
import { evaluarDia, dentroDeHorario, resumenRegla, restriccionesPorFase, validarReglas, FASES } from '../dominio/reglas.js';
import { fechaObjetivo, normalizarRestricciones, normalizarTerminaciones } from '../dominio/contingencia.js';

/** @typedef {import('./puertos.js').RepositorioCirculacion} RepositorioCirculacion */
/** @typedef {import('./puertos.js').Reloj} Reloj */
/** @typedef {import('./puertos.js').FuenteContingencia} FuenteContingencia */
/** @typedef {import('./puertos.js').Bitacora} Bitacora */
/** @typedef {import('../dominio/reglas.js').Reglas} Reglas */
/** @typedef {import('../dominio/reglas.js').Contingencia} Contingencia */

export const DIAS_DEFAULT = 30;
export const DIAS_MAX = 90;

/** @param {unknown} valor @param {string} campo */
function fechaDe(valor, campo = 'fecha') {
  const f = String(valor);
  if (!esFechaValida(f)) throw new ErrorDominio('FECHA_INVALIDA', `"${campo}" debe tener formato AAAA-MM-DD.`);
  return f;
}

/** @param {Contingencia | null} c */
const resumenContingencia = (c) => c && { fase: c.fase, fuente: c.fuente, notas: c.notas ?? null };

/**
 * @param {object} deps
 * @param {RepositorioCirculacion} deps.repositorio
 * @param {Reloj} deps.reloj
 * @param {FuenteContingencia | null} [deps.fuenteContingencia]
 * @param {number} [deps.ttlReglasMs]  cuánto se cachean las reglas leídas del repositorio
 * @param {() => number} [deps.ahoraMs]
 * @param {Bitacora} [deps.bitacora]
 */
export function crearCasosCirculacion({
  repositorio, reloj, fuenteContingencia = null, ttlReglasMs = 60_000, ahoraMs = () => Date.now(), bitacora = console,
}) {
  // Caché de reglas: evita 5 consultas por petición. reemplazarReglas la invalida;
  // cambios hechos directo en la BD se ven a más tardar en ttlReglasMs.
  /** @type {{ t: number, r: Reglas } | null} */
  let cacheReglas = null;
  const reglasVigentes = async () => {
    if (!cacheReglas || ahoraMs() - cacheReglas.t > ttlReglasMs) cacheReglas = { t: ahoraMs(), r: await repositorio.obtenerReglas() };
    return cacheReglas.r;
  };

  /**
   * La app manda holograma y discapacidad. Si la placa está registrada (corrección manual de un admin),
   * esos datos ganan.
   * @param {{ placa: unknown, holograma?: unknown, discapacidad?: unknown }} d
   */
  async function resolverVehiculo(d) {
    const placa = Placa.crear(d.placa);
    const registro = await repositorio.obtenerVehiculo(placa.valor);
    if (registro) {
      return {
        vehiculo: new Vehiculo({ placa, holograma: Holograma.crear(registro.holograma), discapacidad: registro.discapacidad }),
        fuenteHolograma: /** @type {const} */ ('registro'),
      };
    }
    return {
      vehiculo: new Vehiculo({ placa, holograma: Holograma.crear(d.holograma), discapacidad: d.discapacidad === true || d.discapacidad === 'true' }),
      fuenteHolograma: /** @type {const} */ ('app'),
    };
  }

  /** @param {string} desde @param {string} hasta */
  async function datosDelRango(desde, hasta) {
    const [cs, ss] = await Promise.all([repositorio.contingenciasEntre(desde, hasta), repositorio.suspensionesEntre(desde, hasta)]);
    return { contingencias: new Map(cs.map((c) => [c.fecha, c])), suspensiones: new Map(ss.map((s) => [s.fecha, s])) };
  }

  /** @param {unknown} placa */
  async function registroExistente(placa) {
    const p = Placa.crear(placa);
    const v = await repositorio.obtenerVehiculo(p.valor);
    if (!v) throw new ErrorDominio('VEHICULO_NO_ENCONTRADO', 'Vehículo no registrado.');
    return v;
  }

  return {
    // ---------- Consultas de la app ----------

    /**
     * ¿Circula el vehículo? Sin fecha evalúa el momento actual; con fecha y sin hora, el día completo.
     * @param {{ placa: unknown, holograma?: unknown, discapacidad?: unknown, fecha?: unknown, hora?: unknown }} s
     */
    async consultarCirculacion(s) {
      const { vehiculo, fuenteHolograma } = await resolverVehiculo(s);
      const reglas = await reglasVigentes();
      const ahora = reloj();
      const fecha = s.fecha ? fechaDe(s.fecha) : ahora.fecha;
      let hora = null;
      if (s.hora !== undefined && s.hora !== null) {
        if (!esHoraValida(String(s.hora))) throw new ErrorDominio('HORA_INVALIDA', '"hora" debe tener formato HH:MM (24 h).');
        hora = String(s.hora);
      } else if (fecha === ahora.fecha) {
        hora = ahora.hora;
      }

      const { contingencias, suspensiones } = await datosDelRango(fecha, fecha);
      const contingencia = contingencias.get(fecha) ?? null;
      const suspension = suspensiones.get(fecha) ?? null;
      const { restringido, motivos } = evaluarDia({ reglas, fecha, vehiculo, contingencia, suspension });
      const enHorario = hora === null ? true : dentroDeHorario(reglas, hora);

      return {
        vehiculo, fuenteHolograma, fecha, dia: NOMBRE_DIA[diaSemana(fecha)], hora, zonaHoraria: ZONA,
        circula: !(restringido && enHorario),
        restriccionEnElDia: restringido,
        horarioRestriccion: reglas.horario,
        motivos,
        contingencia: resumenContingencia(contingencia),
        programaSuspendido: suspension ? suspension.motivo : null,
      };
    },

    /**
     * Días restringidos en un rango (por defecto 30 días desde hoy, máximo 90).
     * @param {{ placa: unknown, holograma?: unknown, discapacidad?: unknown, desde?: unknown, dias?: unknown }} s
     */
    async calcularDiasNoCircula(s) {
      const { vehiculo, fuenteHolograma } = await resolverVehiculo(s);
      const reglas = await reglasVigentes();
      const desde = s.desde ? fechaDe(s.desde, 'desde') : reloj().fecha;
      const dias = s.dias === undefined ? DIAS_DEFAULT : Number(s.dias);
      if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAX) {
        throw new ErrorDominio('DIAS_INVALIDO', `"dias" debe ser un entero entre 1 y ${DIAS_MAX}.`);
      }
      const hasta = sumarDias(desde, dias - 1);
      const { contingencias, suspensiones } = await datosDelRango(desde, hasta);

      const diasNoCircula = [];
      for (let i = 0; i < dias; i++) {
        const fecha = sumarDias(desde, i);
        const contingencia = contingencias.get(fecha) ?? null;
        const { restringido, motivos } = evaluarDia({ reglas, fecha, vehiculo, contingencia, suspension: suspensiones.get(fecha) ?? null });
        if (restringido) diasNoCircula.push({ fecha, dia: NOMBRE_DIA[diaSemana(fecha)], motivos, contingencia: resumenContingencia(contingencia) });
      }

      return {
        vehiculo, fuenteHolograma, regla: resumenRegla(reglas, vehiculo), horarioRestriccion: reglas.horario,
        desde, hasta, diasNoCircula, nota: 'Las contingencias se incluyen solo cuando ya fueron anunciadas.',
      };
    },

    // ---------- Administración: vehículos ----------

    /** @param {unknown} placa */
    obtenerVehiculo: (placa) => registroExistente(placa),

    /** @param {unknown} placa @param {{ holograma?: unknown, discapacidad?: unknown }} d */
    async registrarVehiculo(placa, d) {
      const v = Vehiculo.crear({ placa, holograma: d.holograma, discapacidad: d.discapacidad === true });
      return repositorio.guardarVehiculo({ placa: v.placa.valor, holograma: v.holograma.valor, discapacidad: v.discapacidad });
    },

    /** @param {unknown} placa */
    async eliminarVehiculo(placa) {
      if (!(await repositorio.eliminarVehiculo(Placa.crear(placa).valor))) {
        throw new ErrorDominio('VEHICULO_NO_ENCONTRADO', 'Vehículo no registrado.');
      }
    },

    // ---------- Administración: contingencias ----------

    /**
     * Registra una contingencia manual. Sin "restricciones", se arman con las reglas de la fase.
     * @param {{ fecha?: unknown, fase?: unknown, paridad?: unknown, terminacionesEngomado?: unknown, restricciones?: unknown, notas?: unknown }} d
     */
    async registrarContingencia(d) {
      const fecha = fechaDe(d.fecha);
      const fase = String(d.fase);
      if (!FASES.includes(fase)) throw new ErrorDominio('FASE_INVALIDA', '"fase" debe ser 1 o 2.');
      if (d.paridad !== undefined && d.paridad !== 'par' && d.paridad !== 'impar') {
        throw new ErrorDominio('PARIDAD_INVALIDA', '"paridad" debe ser "par" o "impar".');
      }
      const paridad = /** @type {'par' | 'impar' | undefined} */ (d.paridad);
      let restricciones;
      if (d.restricciones !== undefined) {
        restricciones = normalizarRestricciones(d.restricciones);
      } else {
        const reglas = await reglasVigentes();
        if (paridad === undefined && reglas.contingencia[fase].some((x) => x.criterio === 'paridad')) {
          throw new ErrorDominio('PARIDAD_REQUERIDA', 'Envía "paridad" (par|impar) según el comunicado de la CAMe, o "restricciones" explícitas.');
        }
        const te = d.terminacionesEngomado === undefined ? undefined : normalizarTerminaciones(d.terminacionesEngomado);
        restricciones = restriccionesPorFase(reglas, fecha, fase, { paridad, terminacionesEngomado: te });
      }
      /** @type {Contingencia} */
      const c = { fecha, fase, restricciones, fuente: 'manual', notas: d.notas ? String(d.notas).slice(0, 500) : null };
      await repositorio.guardarContingencia(c);
      return c;
    },

    /** @param {{ desde?: unknown, hasta?: unknown }} r */
    async listarContingencias({ desde, hasta }) {
      const d = desde ? fechaDe(desde, 'desde') : reloj().fecha;
      return repositorio.contingenciasEntre(d, hasta ? fechaDe(hasta, 'hasta') : sumarDias(d, 30));
    },

    /** @param {unknown} fecha */
    async eliminarContingencia(fecha) {
      if (!(await repositorio.eliminarContingencia(fechaDe(fecha)))) {
        throw new ErrorDominio('CONTINGENCIA_NO_ENCONTRADA', 'No hay contingencia en esa fecha.');
      }
    },

    /**
     * Lee la fuente automática y registra o retira contingencias "automaticas". Lo manual nunca se pisa.
     * @param {{ ahora?: { fecha: string, hora: string } }} [opciones]
     */
    async sincronizarContingencia({ ahora = reloj() } = {}) {
      if (!fuenteContingencia) throw new ErrorDominio('SIN_FUENTE', 'CONTINGENCIA_URL no está configurada.');
      const lectura = await fuenteContingencia.leer();
      const fecha = fechaObjetivo(ahora);

      if (lectura.estado === 'activa' && lectura.fase) {
        const reglas = await reglasVigentes();
        /** @type {Contingencia} */
        const c = {
          fecha,
          fase: lectura.fase,
          restricciones: restriccionesPorFase(reglas, fecha, lectura.fase, { paridad: lectura.paridad }),
          fuente: 'automatica',
          notas: `Detectada automáticamente en ${fuenteContingencia.url}${lectura.paridad ? '' : ' (paridad no detectada, se asumió impar)'}`,
        };
        const guardada = await repositorio.guardarContingencia(c, { respetarManual: true });
        bitacora.info?.(`[contingencia] Fase ${lectura.fase} para ${fecha}${guardada ? '' : ' (ya existe manual, no se modificó)'}`);
      } else if (lectura.estado === 'suspendida') {
        // Retira lo automático de hoy (si aún es horario) y mañana; lo manual no se toca.
        for (const f of [ahora.fecha, fecha]) await repositorio.eliminarContingencia(f, { soloFuente: 'automatica' });
        bitacora.info?.('[contingencia] Suspendida según la fuente');
      }
      return { ...lectura, fecha };
    },

    tieneFuenteContingencia: () => fuenteContingencia !== null,

    // ---------- Administración: suspensiones del programa ----------

    /** @param {{ fecha?: unknown, motivo?: unknown }} d */
    async registrarSuspension(d) {
      const fecha = fechaDe(d.fecha);
      const motivo = String(d.motivo ?? '').trim().slice(0, 200);
      if (!motivo) throw new ErrorDominio('MOTIVO_REQUERIDO', 'Envía "motivo".');
      return repositorio.guardarSuspension({ fecha, motivo });
    },

    /** @param {{ desde?: unknown, hasta?: unknown }} r */
    async listarSuspensiones({ desde, hasta }) {
      const d = desde ? fechaDe(desde, 'desde') : reloj().fecha;
      return repositorio.suspensionesEntre(d, hasta ? fechaDe(hasta, 'hasta') : sumarDias(d, 365));
    },

    /** @param {unknown} fecha */
    async eliminarSuspension(fecha) {
      if (!(await repositorio.eliminarSuspension(fechaDe(fecha)))) {
        throw new ErrorDominio('SUSPENSION_NO_ENCONTRADA', 'No hay suspensión en esa fecha.');
      }
    },

    // ---------- Administración: reglas del programa ----------

    obtenerReglas: () => repositorio.obtenerReglas(),

    /** Reemplaza todas las reglas; se aplican de inmediato. @param {unknown} reglas */
    async reemplazarReglas(reglas) {
      const guardadas = await repositorio.guardarReglas(validarReglas(reglas));
      cacheReglas = null;
      return guardadas;
    },

    estado: () => ({ zona_horaria: ZONA, ahora: reloj() }),
  };
}
