import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { Placa } from '../../../compartido/dominio/Placa.js';

/** Por qué dato se busca un vehículo en el REPUVE. */
export const TIPOS_BUSQUEDA = Object.freeze(['placa', 'niv', 'nci', 'folio']);

const NIV = /^[A-Z0-9]{17}$/; // número de identificación vehicular (VIN)
const CLAVE = /^[A-Z0-9-]{1,20}$/; // NCI (constancia de inscripción) o folio

// Objeto de valor: tipo de búsqueda + valor normalizado (mayúsculas, sin espacios).
export class CriterioBusqueda {
  /** @type {'placa'|'niv'|'nci'|'folio'} */ tipo;
  /** @type {string} */ valor;

  /** @param {'placa'|'niv'|'nci'|'folio'} tipo @param {string} valor ya normalizado y validado */
  constructor(tipo, valor) {
    this.tipo = tipo;
    this.valor = valor;
    Object.freeze(this);
  }

  /**
   * @param {unknown} texto p. ej. "PLACA"
   * @returns {'placa'|'niv'|'nci'|'folio'}
   * @throws {ErrorDominio} TIPO_BUSQUEDA_REQUERIDO | TIPO_BUSQUEDA_INVALIDO
   */
  static tipoDe(texto) {
    const t = String(texto ?? '').trim().toLowerCase();
    if (!t) throw new ErrorDominio('TIPO_BUSQUEDA_REQUERIDO', 'Envía "tipo_busqueda": placa, niv, nci o folio.');
    if (!TIPOS_BUSQUEDA.includes(t)) {
      throw new ErrorDominio('TIPO_BUSQUEDA_INVALIDO', `"tipo_busqueda" debe ser uno de: ${TIPOS_BUSQUEDA.join(', ')}.`);
    }
    return /** @type {'placa'|'niv'|'nci'|'folio'} */ (t);
  }

  /**
   * @param {unknown} tipoTexto
   * @param {unknown} valorTexto lo que escribió la persona, p. ej. "abc-1234" o un NIV
   * @returns {CriterioBusqueda}
   * @throws {ErrorDominio} VALOR_REQUERIDO | PLACA_INVALIDA | NIV_INVALIDO | NCI_INVALIDO | FOLIO_INVALIDO
   */
  static crear(tipoTexto, valorTexto) {
    const tipo = CriterioBusqueda.tipoDe(tipoTexto);
    const valor = String(valorTexto ?? '').toUpperCase().replace(/\s/g, '');
    if (!valor) throw new ErrorDominio('VALOR_REQUERIDO', 'Envía "valor".');

    if (tipo === 'placa') return new CriterioBusqueda(tipo, Placa.crear(valor).valor);
    if (tipo === 'niv') {
      const niv = valor.replace(/-/g, '');
      if (!NIV.test(niv)) throw new ErrorDominio('NIV_INVALIDO', 'El NIV debe tener exactamente 17 caracteres alfanuméricos.');
      return new CriterioBusqueda(tipo, niv);
    }
    if (!CLAVE.test(valor)) {
      const codigo = tipo === 'nci' ? 'NCI_INVALIDO' : 'FOLIO_INVALIDO';
      throw new ErrorDominio(codigo, `El ${tipo === 'nci' ? 'NCI' : 'folio'} debe tener de 1 a 20 letras, dígitos o guiones.`);
    }
    return new CriterioBusqueda(tipo, valor);
  }

  toJSON() { return { tipo: this.tipo, valor: this.valor }; }
}
