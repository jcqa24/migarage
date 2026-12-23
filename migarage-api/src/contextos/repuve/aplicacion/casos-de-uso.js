import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { CriterioBusqueda } from '../dominio/CriterioBusqueda.js';
import { validarResultado } from '../dominio/resultado.js';
import { vigenteHoy } from '../../../compartido/dominio/VigenciaDiaria.js';

/** @typedef {import('./puertos.js').FuenteRepuve} FuenteRepuve */
/** @typedef {import('./puertos.js').RepositorioRepuve} RepositorioRepuve */
/** @typedef {import('./puertos.js').ConsultaRepuve} ConsultaRepuve */

const LIMITE_HISTORIAL = 50;

/** @param {unknown} id @returns {number} */
function idDe(id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0 || String(id).trim() !== String(n)) {
    throw new ErrorDominio('ID_INVALIDO', 'El id de la consulta debe ser un entero positivo.');
  }
  return n;
}

/**
 * @param {object} deps
 * @param {FuenteRepuve | null} deps.fuente  null si no hay proveedor configurado
 * @param {RepositorioRepuve} deps.repositorio
 * @param {() => Date} [deps.ahora]
 */
export function crearCasosRepuve({ fuente, repositorio, ahora = () => new Date() }) {
  /** Consultas al proveedor en curso, por criterio: las peticiones simultáneas comparten una sola. */
  /** @type {Map<string, Promise<ConsultaRepuve>>} */
  const enCurso = new Map();

  /** Último resultado confirmado (completada / no_encontrado) de hoy en CDMX, si lo hay. @param {CriterioBusqueda} criterio */
  async function resultadoDeHoy(criterio) {
    const ahoraMismo = ahora();
    return (await repositorio.historial(criterio, 10))
      .find((c) => (c.estatus === 'completada' || c.estatus === 'no_encontrado') && vigenteHoy(c.actualizadoEn, ahoraMismo)) ?? null;
  }

  /**
   * Consulta al proveedor y guarda el resultado (también si falla, para auditoría).
   * @param {CriterioBusqueda} criterio @param {string} usuario @param {FuenteRepuve} f
   * @returns {Promise<ConsultaRepuve>}
   */
  async function consultarProveedor(criterio, usuario, f) {
    const id = await repositorio.crear({ criterio, proveedor: f.nombre, usuario, en: ahora() });
    let resultado;
    try {
      resultado = validarResultado(await f.consultar(criterio));
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      await repositorio.finalizar(id, { estatus: 'fallida', error: motivo.slice(0, 500), en: ahora() });
      if (e instanceof ErrorDominio) throw new ErrorDominio(e.codigo, e.message, { ...e.detalle, consulta_id: id });
      throw e;
    }
    await repositorio.finalizar(id, { ...resultado, error: null, en: ahora() });
    return /** @type {ConsultaRepuve} */ (await repositorio.obtener(id));
  }

  return {
    fuenteConfigurada: () => fuente != null,

    /**
     * Consulta el REPUVE como máximo una vez al día por vehículo: si ya hay un resultado confirmado
     * de hoy (CDMX), se devuelve ese a cualquier usuario sin volver a pagar al proveedor.
     * Un fallo no se reutiliza (la siguiente petición reintenta) y lleva `consulta_id` en el detalle del error.
     * @param {{ tipo: unknown, valor: unknown, usuario: string }} s
     * @returns {Promise<ConsultaRepuve & { desdeCache: boolean }>}
     */
    async consultar({ tipo, valor, usuario }) {
      const criterio = CriterioBusqueda.crear(tipo, valor);
      if (!fuente) throw new ErrorDominio('SIN_FUENTE', 'La consulta REPUVE no está configurada: falta el proveedor autorizado.');

      const previa = await resultadoDeHoy(criterio);
      if (previa) return { ...previa, desdeCache: true };

      const clave = `${criterio.tipo}:${criterio.valor}`;
      const pendiente = enCurso.get(clave);
      if (pendiente) return { ...(await pendiente), desdeCache: true };

      const nueva = consultarProveedor(criterio, usuario, fuente);
      enCurso.set(clave, nueva);
      try {
        return { ...(await nueva), desdeCache: false };
      } finally {
        enCurso.delete(clave);
      }
    },

    /** @param {{ id: unknown }} s @returns {Promise<ConsultaRepuve>} */
    async obtener({ id }) {
      const c = await repositorio.obtener(idDe(id));
      if (!c) throw new ErrorDominio('CONSULTA_NO_ENCONTRADA', 'No existe una consulta REPUVE con ese id.');
      return c;
    },

    /** Últimas consultas de un mismo vehículo. @param {{ tipo: unknown, valor: unknown }} s */
    async historial({ tipo, valor }) {
      const criterio = CriterioBusqueda.crear(tipo, valor);
      return { criterio, consultas: await repositorio.historial(criterio, LIMITE_HISTORIAL) };
    },
  };
}
