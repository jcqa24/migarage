// Casos de uso de notificaciones: el aviso diario de si los autos de cada cliente circulan hoy.
import { ErrorDominio } from '../../../compartido/dominio/ErrorDominio.js';
import { fechaCdmx } from '../../../compartido/dominio/VigenciaDiaria.js';
import { crearAviso } from '../dominio/AvisoCirculacion.js';

export const TIPO_CIRCULACION = 'circulacion_diaria';

/** @typedef {{ fecha: string, clientes: number, enviados: number, yaEnviados: number, sinTelefono: number, fallidos: number }} ResumenEnvio */

/**
 * @param {object} deps
 * @param {import('./puertos.js').ConsultorAutos} deps.autos
 * @param {import('./puertos.js').RepositorioTelefonos} deps.telefonos
 * @param {import('./puertos.js').RepositorioEnvios} deps.envios
 * @param {import('./puertos.js').EnviadorPush | null} deps.enviador  null = push desactivado
 * @param {() => Date} [deps.ahora]
 * @param {import('./puertos.js').Bitacora} [deps.bitacora]
 */
export function crearCasosNotificaciones({ autos, telefonos, envios, enviador, ahora = () => new Date(), bitacora = { error: () => {} } }) {
  /**
   * Lo que toca avisar hoy. Un auto que no se pudo evaluar se omite: nunca se le dice a alguien que circula sin saberlo.
   * @param {string} fecha @param {string} [soloCliente]
   */
  async function avisosDe(fecha, soloCliente) {
    /** @type {Map<string, import('../dominio/AvisoCirculacion.js').CirculacionDelDia[]>} */
    const porCliente = new Map();
    for (const a of await autos.registrados()) {
      if (soloCliente !== undefined && a.clienteId !== soloCliente) continue;
      try {
        const c = await autos.circulacion(a, fecha);
        porCliente.set(a.clienteId, [...(porCliente.get(a.clienteId) ?? []), c]);
      } catch (e) {
        bitacora.error(`no se pudo evaluar un auto del cliente ${a.clienteId}`, e);
      }
    }
    const tokens = await telefonos.de([...porCliente.keys()]);
    return [...porCliente].map(([clienteId, xs]) => ({ clienteId, aviso: crearAviso(xs, fecha), tokens: tokens.get(clienteId) ?? [] }));
  }

  /** ¿Le llegó al menos a un teléfono? @param {string[]} tokens @param {import('../dominio/AvisoCirculacion.js').Aviso} aviso @param {string} clienteId */
  async function mandar(tokens, aviso, clienteId) {
    let llego = false;
    for (const t of tokens) {
      try {
        if (await /** @type {import('./puertos.js').EnviadorPush} */ (enviador).enviar(t, aviso, { tipo: TIPO_CIRCULACION }) === 'enviado') llego = true;
      } catch (e) {
        bitacora.error(`falló el envío a un teléfono del cliente ${clienteId}`, e);
      }
    }
    return llego;
  }

  return {
    activas: () => enviador !== null,

    /** Muestra los avisos de hoy sin enviar nada. @param {{ clienteId?: string }} [o] */
    async vistaPrevia({ clienteId } = {}) {
      const fecha = fechaCdmx(ahora());
      return { fecha, avisos: (await avisosDe(fecha, clienteId)).map(({ tokens, ...a }) => ({ ...a, telefonos: tokens.length })) };
    },

    /**
     * Envía el aviso de hoy, una sola vez por cliente y día aunque se llame varias veces o haya varias réplicas.
     * @param {{ clienteId?: string }} [o]  clienteId: solo a ese cliente
     * @returns {Promise<ResumenEnvio>}
     */
    async enviarCirculacion({ clienteId } = {}) {
      if (!enviador) throw new ErrorDominio('PUSH_DESACTIVADO', 'Las notificaciones están apagadas (PUSH_NOTIFICACIONES_ACTIVAS).');
      const fecha = fechaCdmx(ahora());
      const avisos = await avisosDe(fecha, clienteId);
      const r = { fecha, clientes: avisos.length, enviados: 0, yaEnviados: 0, sinTelefono: 0, fallidos: 0 };
      if (avisos.some((a) => a.tokens.length)) await enviador.preparar();
      for (const { clienteId: id, aviso, tokens } of avisos) {
        const clave = { clienteId: id, tipo: TIPO_CIRCULACION, fecha };
        try {
          if (!tokens.length) r.sinTelefono++;
          else if (!(await envios.reservar(clave, aviso, ahora()))) r.yaEnviados++;
          else if (await mandar(tokens, aviso, id)) r.enviados++;
          else {
            r.fallidos++;
            await envios.liberar(clave);
          }
        } catch (e) {
          bitacora.error(`no se pudo registrar el envío del cliente ${id}`, e);
          r.fallidos++;
        }
      }
      return r;
    },
  };
}
