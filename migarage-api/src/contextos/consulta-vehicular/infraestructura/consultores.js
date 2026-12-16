// Adaptadores de salida: implementan los puertos de la consulta vehicular llamando en el mismo proceso
// a los casos de uso de los otros contextos. Los datos de cada sección usan el mismo JSON que la ruta
// propia de ese contexto (/v1/circulacion, /v1/multas, /v1/verificacion), para que la app los lea igual.
import { consultado, requiereCaptcha } from '../dominio/informe.js';
import { consultaAJson, diasAJson } from '../../circulacion/infraestructura/http/rutas.js';
import { resultadoAJson } from '../../multas/infraestructura/http/rutas.js';
import { calendarioAJson } from '../../verificacion/infraestructura/http/rutas.js';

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
