// Boleta (constancia) de verificación que sube el cliente. La verificación es semestral:
// una boleta cuenta para el semestre en que se sube, y en el siguiente hay que subir otra.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { fechaCdmx } from '../../../compartido/dominio/VigenciaDiaria.js';

/** @typedef {{ mime: string, contenido: Uint8Array }} Boleta */

/** El tipo se reconoce por los primeros bytes: lo que declara quien sube el archivo no es confiable. */
const FIRMAS = [
  { mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
];

/**
 * @param {Uint8Array | null} contenido
 * @returns {Boleta}
 * @throws {ErrorDominio} BOLETA_REQUERIDA | BOLETA_INVALIDA
 */
export function crearBoleta(contenido) {
  if (!contenido?.length) throw new ErrorDominio('BOLETA_REQUERIDA', 'Envía la boleta como el cuerpo de la petición (foto JPG o PNG, o PDF).');
  const tipo = FIRMAS.find((f) => f.bytes.every((b, i) => contenido[i] === b));
  if (!tipo) throw new ErrorDominio('BOLETA_INVALIDA', 'La boleta debe ser una foto JPG o PNG, o un PDF.');
  return { mime: tipo.mime, contenido };
}

/** Semestre en CDMX, p. ej. '2026-2'. @param {Date} fecha */
export function semestreDe(fecha) {
  const [anio, mes] = fechaCdmx(fecha).split('-');
  return `${anio}-${Number(mes) <= 6 ? 1 : 2}`;
}
