// Adaptadores de salida: implementan los puertos de la consulta vehicular llamando en el mismo proceso
// a los casos de uso de los otros contextos. Los datos de cada sección usan el mismo JSON que la ruta
// propia de ese contexto (/v1/circulacion, /v1/multas, /v1/verificacion, /v1/repuve), para que la app los lea igual.
import { consultado, noDisponible, requiereCaptcha } from '../dominio/informe.js';
import { consultaAJson, diasAJson } from '../../circulacion/infraestructura/http/rutas.js';
import { resultadoAJson } from '../../multas/infraestructura/http/rutas.js';
import { calendarioAJson } from '../../verificacion/infraestructura/http/rutas.js';
import { consultaAJson as consultaRepuveAJson } from '../../repuve/infraestructura/http/rutas.js';
import { clienteDe } from '../../flota/infraestructura/http/rutas.js';

/** @typedef {import('../aplicacion/puertos.js').ConsultorCirculacion} ConsultorCirculacion */
/** @typedef {import('../aplicacion/puertos.js').ConsultorMultas} ConsultorMultas */
/** @typedef {import('../aplicacion/puertos.js').ConsultorVerificacion} ConsultorVerificacion */

/**
 * @param {ReturnType<typeof import('../../circulacion/aplicacion/casos-de-uso.js').crearCasosCirculacion>} casos
 * @returns {ConsultorCirculacion}
 */
export function consultorCirculacion(casos) {
  const vehiculo = (/** @type {import('../dominio/SolicitudConsulta.js').SolicitudConsulta} */ s) =>
    ({ placa: s.placa.valor, holograma: s.holograma.valor, discapacidad: s.discapacidad });
  return {
    consultarHoy: async (s) => consultado(consultaAJson(await casos.consultarCirculacion(vehiculo(s)))),
    diasNoCircula: async (s, dias) => consultado(diasAJson(await casos.calcularDiasNoCircula({ ...vehiculo(s), dias }))),
  };
}

/**
 * @param {ReturnType<typeof import('../../multas/aplicacion/casos-de-uso.js').crearCasosMultas>} casos
 * @returns {ConsultorMultas}
 */
export function consultorMultas(casos) {
  /** @param {Awaited<ReturnType<typeof casos.iniciarConsulta>>} r */
  const aResultado = (r) => {
    if (r.estatus !== 'completada') return requiereCaptcha(resultadoAJson(r));
    // Una consulta sin cobertura completa funcionó, pero no permite afirmar que no hay más multas.
    const doc = /** @type {Record<string, any>} */ (r.resultado);
    return { ...consultado(resultadoAJson(r), { completo: doc.cobertura === 'completa' }), tenencia: doc.tenencia ?? null };
  };
  const estados = () => casos.estadosDisponibles().map((e) => ({ clave: e.entidad.clave, nombre: e.entidad.nombre, fuente: e.fuente, tipo: e.tipo }));
  return {
    estados,
    soporta: (entidad) => estados().some((e) => e.clave === entidad.clave),
    iniciar: async ({ entidad, placa, usuario }) => aResultado(await casos.iniciarConsulta({ estado: entidad.clave, placa, usuario })),
    resolverCaptcha: async (d) => aResultado(await casos.resolverCaptcha(d)),
  };
}

/**
 * Busca la placa en el REPUVE (el contexto REPUVE reutiliza el resultado del día).
 * @param {ReturnType<typeof import('../../repuve/aplicacion/casos-de-uso.js').crearCasosRepuve>} casos
 * @returns {import('../aplicacion/puertos.js').ConsultorRepuve}
 */
export function consultorRepuve(casos) {
  return {
    disponible: () => casos.fuenteConfigurada(),
    consultar: async ({ placa, usuario }) =>
      consultado(consultaRepuveAJson(await casos.consultar({ tipo: 'placa', valor: placa, usuario }))),
  };
}

/**
 * @param {ReturnType<typeof import('../../verificacion/aplicacion/casos-de-uso.js').crearCasosVerificacion>} casos
 * @returns {ConsultorVerificacion}
 */
export function consultorVerificacion(casos) {
  return {
    estados: async () => (await casos.listarEstados()).map((e) => e.toJSON()),
    consultar: async (s) => consultado(calendarioAJson(await casos.consultarCalendario({
      estado: s.estadoRegistro.clave, placa: s.placa.valor, tipoVehiculo: s.tipoVehiculo.valor, municipio: s.municipio ?? undefined,
    }))),
  };
}

/** @typedef {ReturnType<typeof import('../../flota/aplicacion/casos-de-uso.js').crearCasosFlota>} CasosFlota */

/** Por qué todavía no hay un dato guardado. @param {string} estado @param {{ codigo: string, mensaje: string } | undefined} fallo */
function sinDato(estado, fallo) {
  if (estado === 'sin_fuente') return noDisponible('SIN_FUENTE', 'No hay una fuente configurada para este dato.');
  if (fallo) return noDisponible(fallo.codigo, fallo.mensaje);
  return noDisponible('PENDIENTE_SINCRONIZACION', 'Este dato se actualiza todos los días a la 1:00; todavía no se consulta para esta placa.');
}

/**
 * Multas desde lo que guardó la sincronización diaria (solo de los vehículos registrados por quien consulta).
 * @param {Parameters<typeof consultorMultas>[0]} casosMultas  para el catálogo de estados
 * @param {CasosFlota} flota
 * @returns {ConsultorMultas}
 */
export function consultorMultasGuardadas(casosMultas, flota) {
  const { estados, soporta } = consultorMultas(casosMultas);
  return {
    estados,
    soporta,
    async iniciar({ entidad, placa, usuario }) {
      const v = await flota.obtener(clienteDe(usuario), placa);
      const m = v.multas[entidad.clave];
      if (!m?.consultadoEn) return sinDato(m?.estado ?? 'sin_fuente', v.errores[entidad.clave]);
      const tenencia = entidad.clave === 'CMX' && v.tenencia.consultadoEn ? v.tenencia.estado : null;
      const datos = {
        estatus: 'completada', desde_cache: true, estado: entidad.clave, placa: v.placa, fuente: m.fuente, consultado_en: m.consultadoEn,
        cobertura: m.cobertura, mensaje_cobertura: m.mensajeCobertura, total_multas: m.total, monto_total: m.montoTotal, multas: m.multas,
        ...(tenencia ? { tenencia } : {}),
      };
      return { ...consultado(datos, { completo: m.cobertura === 'completa' }), tenencia };
    },
    // Nunca se entrega un CAPTCHA a la app, así que no hay nada que continuar: el caso de uso responde CONSULTA_NO_ENCONTRADA antes.
    resolverCaptcha: async () => noDisponible('CONSULTA_NO_ENCONTRADA', 'No hay una consulta pendiente.'),
  };
}

/**
 * REPUVE desde lo que guardó la sincronización diaria.
 * @param {Parameters<typeof consultorRepuve>[0]} casosRepuve
 * @param {CasosFlota} flota
 * @returns {import('../aplicacion/puertos.js').ConsultorRepuve}
 */
export function consultorRepuveGuardado(casosRepuve, flota) {
  return {
    disponible: () => casosRepuve.fuenteConfigurada(),
    async consultar({ placa, usuario }) {
      const v = await flota.obtener(clienteDe(usuario), placa);
      const { estado, datos, consultadoEn } = v.repuve;
      if (!consultadoEn) return sinDato(estado, v.errores.repuve);
      return consultado({
        desde_cache: true, tipo_busqueda: 'placa', valor: v.placa,
        estatus: estado === 'no_encontrado' ? 'no_encontrado' : 'completada', ...datos, consultado_en: consultadoEn,
      });
    },
  };
}
