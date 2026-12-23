// Agregado: el vehículo que registró un cliente y lo último que se sabe de él.
// Regla central: un fallo al sincronizar nunca borra ni reemplaza el último dato confirmado,
// y la falta de datos nunca se presenta como "sin multas" o "sin adeudos".
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { Placa } from '../../../compartido/dominio/Placa.js';
import { Holograma } from '../../../compartido/dominio/Holograma.js';
import { EntidadFederativa } from '../../../compartido/dominio/EntidadFederativa.js';

export const TIPOS = Object.freeze(['auto', 'moto']);

/** Entidades donde se buscan multas de cada vehículo, sin importar qué estado emitió la placa. */
export const ENTIDADES_MULTAS = Object.freeze(['CMX', 'MEX', 'MOR']);

/** @typedef {'pendiente'|'al_dia'|'con_multas'|'no_disponible'|'sin_fuente'} EstadoMultas */
/** @typedef {'pendiente'|'sin_adeudos'|'con_adeudos'|'no_localizada'|'desconocido'} EstadoTenencia */
/** @typedef {'pendiente'|'sin_reporte'|'con_reporte'|'no_encontrado'|'sin_fuente'} EstadoRepuve */

/**
 * @typedef {object} MultasEntidad
 * @property {EstadoMultas} estado
 * @property {number | null} total
 * @property {number | null} montoTotal
 * @property {string | null} cobertura
 * @property {string | null} mensajeCobertura
 * @property {string | null} fuente
 * @property {string | null} consultadoEn  ISO 8601; null si nunca se ha confirmado
 * @property {Record<string, any>[]} multas
 */

/**
 * @typedef {object} NoCircula
 * @property {string | null} dia       día entre semana, p. ej. 'lunes'; null si circula entre semana
 * @property {string | null} sabados
 * @property {string} descripcion
 * @property {string} desde
 * @property {string} hasta
 * @property {{ fecha: string, dia: string }[]} fechas
 */

/**
 * @typedef {object} DatosRepuve
 * @property {'completada'|'no_encontrado'} estatus
 * @property {Record<string, unknown> | null} vehiculo
 * @property {Record<string, unknown>[]} alertas
 * @property {string | null} mensaje
 * @property {string} consultadoEn
 */

/** @typedef {{ codigo: string, mensaje: string }} Fallo */

/**
 * @typedef {object} Registro  lo que captura el cliente
 * @property {string} clienteId
 * @property {string} placa
 * @property {'auto'|'moto'} tipoVehiculo
 * @property {string} estadoRegistro
 * @property {string | null} holograma
 * @property {boolean} discapacidad
 */

/**
 * @typedef {object} Situacion  lo que llena la sincronización
 * @property {NoCircula | null} noCircula
 * @property {Record<string, MultasEntidad>} multas  por clave ISO
 * @property {{ estado: EstadoTenencia, consultadoEn: string | null }} tenencia
 * @property {{ estado: EstadoRepuve, datos: Omit<DatosRepuve, 'consultadoEn' | 'estatus'> | null, consultadoEn: string | null }} repuve
 * @property {string | null} sincronizadoEn
 * @property {Record<string, Fallo>} errores
 */

/** @typedef {Registro & Situacion & { id: number }} VehiculoCliente */

/**
 * @template T
 * @typedef {{ ok: true, datos: T } | { ok: false, fallo: Fallo }} Lectura  resultado de preguntarle a una fuente
 */

/**
 * @typedef {object} Lecturas
 * @property {Lectura<NoCircula | null>} [circulacion]
 * @property {Record<string, Lectura<Record<string, any>>>} [multas]  documento de resultado del contexto multas, por entidad
 * @property {Lectura<DatosRepuve>} [repuve]
 */

/**
 * Valida lo que envía el cliente.
 * @param {Record<string, unknown>} d
 * @returns {Registro}
 * @throws {ErrorDominio} CLIENTE_REQUERIDO | PLACA_* | TIPO_VEHICULO_* | ESTADO_INVALIDO | HOLOGRAMA_* | DISCAPACIDAD_INVALIDA
 */
export function crearRegistro(d) {
  const clienteId = String(d.cliente_id ?? '').trim();
  if (!clienteId || clienteId.length > 120) throw new ErrorDominio('CLIENTE_REQUERIDO', 'Falta el cliente dueño del vehículo (máximo 120 caracteres).');
  const placa = Placa.crear(d.placa).valor;
  const tipo = String(d.tipo_vehiculo ?? '').trim().toLowerCase();
  if (!tipo) throw new ErrorDominio('TIPO_VEHICULO_REQUERIDO', 'Envía "tipo_vehiculo": auto o moto.');
  if (!TIPOS.includes(tipo)) throw new ErrorDominio('TIPO_VEHICULO_INVALIDO', 'tipo_vehiculo debe ser auto o moto.');
  if (d.discapacidad !== undefined && typeof d.discapacidad !== 'boolean') {
    throw new ErrorDominio('DISCAPACIDAD_INVALIDA', '"discapacidad" debe ser true o false.');
  }
  return {
    clienteId,
    placa,
    tipoVehiculo: /** @type {'auto'|'moto'} */ (tipo),
    estadoRegistro: EntidadFederativa.crear(d.estado_registro || 'CMX').clave,
    holograma: tipo === 'auto' ? Holograma.crear(d.holograma).valor : null,
    discapacidad: d.discapacidad === true,
  };
}

/** @returns {MultasEntidad} */
export const multasPendientes = () => ({
  estado: 'pendiente', total: null, montoTotal: null, cobertura: null, mensajeCobertura: null, fuente: null, consultadoEn: null, multas: [],
});

/**
 * Entidad sin fuente (hoy, Estado de México): se llena con 0 multas por decisión del negocio.
 * El estado sigue siendo 'sin_fuente', no 'al_dia', para que se distinga de un 0 confirmado.
 * @returns {MultasEntidad}
 */
export const multasSinFuente = () => ({
  ...multasPendientes(), estado: 'sin_fuente', total: 0, montoTotal: 0, mensajeCobertura: 'Aún no hay una fuente para consultar multas de esta entidad.',
});

/** Situación de un vehículo que todavía no se sincroniza. @returns {Situacion} */
export const situacionInicial = () => ({
  noCircula: null,
  multas: Object.fromEntries(ENTIDADES_MULTAS.map((e) => [e, multasPendientes()])),
  tenencia: { estado: 'pendiente', consultadoEn: null },
  repuve: { estado: 'pendiente', datos: null, consultadoEn: null },
  sincronizadoEn: null,
  errores: {},
});

/** Solo con cobertura completa se puede afirmar que no hay multas. @param {Record<string, any>} r @returns {EstadoMultas} */
export function estadoDeMultas(r) {
  if (r.total_multas > 0) return 'con_multas';
  return r.cobertura === 'completa' ? 'al_dia' : 'no_disponible';
}

const TENENCIA = ['sin_adeudos', 'con_adeudos', 'no_localizada', 'desconocido'];

/** @param {Record<string, any>} r @returns {MultasEntidad} */
const multasConfirmadas = (r) => ({
  estado: estadoDeMultas(r),
  total: r.total_multas,
  montoTotal: r.monto_total,
  cobertura: r.cobertura,
  mensajeCobertura: r.mensaje_cobertura ?? null,
  fuente: r.fuente ?? null,
  consultadoEn: r.consultado_en,
  multas: r.multas,
});

/**
 * Aplica lo que respondió cada fuente. Lo que falló queda en `errores` y conserva su último dato confirmado;
 * si nunca lo hubo, distingue "todavía no" (pendiente) de "no hay de dónde consultarlo" (sin_fuente).
 * @param {VehiculoCliente} v
 * @param {Lecturas} lecturas  solo se tocan las fuentes presentes
 * @param {Date} ahora
 * @returns {VehiculoCliente}
 */
export function aplicarLecturas(v, lecturas, ahora) {
  const nuevo = { ...v, multas: { ...v.multas }, errores: { ...v.errores }, sincronizadoEn: ahora.toISOString() };
  /** @param {string} fuente @param {Fallo | null} fallo */
  const anotar = (fuente, fallo) => {
    if (fallo) nuevo.errores[fuente] = fallo;
    else delete nuevo.errores[fuente];
  };
  /** @param {Fallo} fallo */
  const sinDato = (fallo) => (fallo.codigo === 'SIN_FUENTE' || fallo.codigo === 'ESTADO_NO_SOPORTADO' ? 'sin_fuente' : 'pendiente');

  if (lecturas.circulacion) {
    if (lecturas.circulacion.ok) nuevo.noCircula = lecturas.circulacion.datos;
    anotar('circulacion', lecturas.circulacion.ok ? null : lecturas.circulacion.fallo);
  }

  for (const [entidad, l] of Object.entries(lecturas.multas ?? {})) {
    const previo = v.multas[entidad] ?? multasPendientes();
    if (l.ok) {
      nuevo.multas[entidad] = multasConfirmadas(l.datos);
      // La tenencia no tiene fuente propia: llega dentro de la consulta de multas de CDMX.
      if (TENENCIA.includes(l.datos.tenencia)) nuevo.tenencia = { estado: l.datos.tenencia, consultadoEn: l.datos.consultado_en };
    } else if (!previo.consultadoEn) {
      nuevo.multas[entidad] = sinDato(l.fallo) === 'sin_fuente' ? multasSinFuente() : multasPendientes();
    }
    anotar(entidad, l.ok || sinDato(l.fallo) === 'sin_fuente' ? null : l.fallo);
  }

  if (lecturas.repuve) {
    const l = lecturas.repuve;
    if (l.ok) {
      const { estatus, vehiculo, alertas, mensaje, consultadoEn } = l.datos;
      const estado = estatus === 'no_encontrado' ? 'no_encontrado' : alertas.length ? 'con_reporte' : 'sin_reporte';
      nuevo.repuve = { estado, datos: { vehiculo, alertas, mensaje }, consultadoEn };
    } else if (!v.repuve.consultadoEn) {
      nuevo.repuve = { ...v.repuve, estado: sinDato(l.fallo) };
    }
    anotar('repuve', l.ok || sinDato(l.fallo) === 'sin_fuente' ? null : l.fallo);
  }
  return nuevo;
}
