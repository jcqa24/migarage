// Reglas para importar el registro oficial de multas de un estado (archivo CSV autorizado).
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { Placa } from '../../../compartido/dominio/Placa.js';

/** @typedef {import('./Multa.js').TipoAutoridad} TipoAutoridad */
/** @typedef {import('./cobertura.js').EstadoFuenteRegistro} EstadoFuenteRegistro */

/**
 * @typedef {object} FilaRegistro  una multa normalizada lista para guardarse
 * @property {string} idExterno    clave de deduplicación dentro de la fuente
 * @property {string} placa
 * @property {string | null} folio
 * @property {string} motivo
 * @property {number | null} montoNumero
 * @property {string | null} fecha  'AAAA-MM-DD' o 'AAAA-MM-DD HH:MM:SS'
 * @property {string} estatus
 * @property {TipoAutoridad} autoridadTipo
 * @property {string | null} autoridad
 * @property {string | null} municipio
 */

// Encabezados aceptados: los del formato acordado con Morelos (inglés) y sus equivalentes en español.
const CAMPOS = {
  idExterno: ['id_externo', 'external_id'],
  placa: ['placa', 'plate'],
  folio: ['folio'],
  motivo: ['motivo', 'description'],
  monto: ['monto', 'amount_mxn'],
  fecha: ['fecha', 'occurred_at'],
  estatus: ['estatus', 'status'],
  autoridadTipo: ['autoridad_tipo', 'issuing_authority_type'],
  autoridad: ['autoridad', 'issuing_authority_name'],
  municipio: ['municipio', 'municipality'],
};

/** @type {Record<string, TipoAutoridad>} */
const AUTORIDADES = {
  estatal: 'estatal', state: 'estatal',
  municipal: 'municipal',
  federal: 'federal',
  desconocida: 'desconocida', unknown: 'desconocida',
};

const FECHA = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/;

/** @param {Record<string, unknown>} fila @param {keyof typeof CAMPOS} campo @param {number} max */
function texto(fila, campo, max) {
  for (const k of CAMPOS[campo]) {
    const v = fila[k];
    if (v != null && String(v).trim() !== '') return String(v).trim().slice(0, max);
  }
  return null;
}

/** @param {string} m */
const invalida = (m) => new ErrorDominio('FILA_INVALIDA', m);

/**
 * Valida y normaliza una fila del archivo.
 * @param {Record<string, unknown>} fila
 * @returns {FilaRegistro}
 * @throws {ErrorDominio} FILA_INVALIDA | PLACA_INVALIDA | PLACA_REQUERIDA
 */
export function normalizarFilaRegistro(fila) {
  const placa = Placa.crear(texto(fila, 'placa', 20));
  const motivo = texto(fila, 'motivo', 2000);
  if (!motivo) throw invalida('Falta el motivo (description).');
  const folio = texto(fila, 'folio', 100);
  // Sin identificador estable no se puede deduplicar entre importaciones.
  const idExterno = texto(fila, 'idExterno', 150) ?? (folio ? `folio:${folio}` : null);
  if (!idExterno) throw invalida('Falta external_id o folio para identificar la multa.');

  const montoTxt = texto(fila, 'monto', 30);
  const montoNumero = montoTxt === null ? null : Number(montoTxt.replace(/[$,\s]/g, ''));
  if (montoNumero !== null && (!Number.isFinite(montoNumero) || montoNumero < 0)) throw invalida(`Monto inválido: ${montoTxt}.`);

  const fecha = texto(fila, 'fecha', 19);
  if (fecha !== null && !FECHA.test(fecha)) throw invalida(`Fecha inválida: ${fecha}. Usa AAAA-MM-DD o AAAA-MM-DD HH:MM:SS.`);

  const tipoTxt = (texto(fila, 'autoridadTipo', 20) ?? 'desconocida').toLowerCase();
  const autoridadTipo = AUTORIDADES[tipoTxt];
  if (!autoridadTipo) throw invalida(`Tipo de autoridad inválido: ${tipoTxt}.`);

  return {
    idExterno,
    placa: placa.valor,
    folio,
    motivo,
    montoNumero,
    fecha,
    estatus: (texto(fila, 'estatus', 40) ?? 'desconocido').toLowerCase(),
    autoridadTipo,
    autoridad: texto(fila, 'autoridad', 180),
    municipio: texto(fila, 'municipio', 120),
  };
}

/**
 * Resultado de una importación y su efecto sobre la fuente.
 * Una importación sin rechazos deja la fuente 'disponible' (cobertura completa); con rechazos, 'parcial'.
 * Si no se guardó ninguna fila, la fuente conserva su estado anterior: los datos previos siguen valiendo.
 * @param {{ leidas: number, insertadas: number, rechazadas: number }} c
 * @returns {{ estatus: 'exito' | 'parcial' | 'fallida', estadoFuente: EstadoFuenteRegistro | null }}
 */
export function resumirImportacion({ insertadas, rechazadas }) {
  if (insertadas === 0) return { estatus: 'fallida', estadoFuente: null };
  if (rechazadas === 0) return { estatus: 'exito', estadoFuente: 'disponible' };
  return { estatus: 'parcial', estadoFuente: 'parcial' };
}
