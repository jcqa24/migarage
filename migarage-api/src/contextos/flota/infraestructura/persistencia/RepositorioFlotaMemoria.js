// Adaptador en memoria del puerto RepositorioFlota (demo y pruebas).
import { situacionInicial } from '../../dominio/VehiculoCliente.js';

/** @typedef {import('../../dominio/VehiculoCliente.js').VehiculoCliente} VehiculoCliente */

/** @returns {import('../../aplicacion/puertos.js').RepositorioFlota} */
export function crearRepositorioFlotaMemoria() {
  /** @type {Map<number, VehiculoCliente>} */
  const filas = new Map();
  /** @type {Map<string, import('../../dominio/Boleta.js').Boleta & { subidaEn: string }>} por `vehiculo:semestre` */
  const boletas = new Map();
  let siguiente = 1;
  const copia = (/** @type {VehiculoCliente | undefined} */ v) => (v ? structuredClone(v) : null);
  const buscar = (/** @type {string} */ clienteId, /** @type {string} */ placa) =>
    [...filas.values()].find((v) => v.clienteId === clienteId && v.placa === placa);
  const filtrar = (/** @type {(v: VehiculoCliente) => boolean} */ f) => structuredClone([...filas.values()].filter(f));

  return {
    async guardarRegistro(r) {
      const previo = buscar(r.clienteId, r.placa);
      const v = { ...(previo ?? { id: siguiente++, ...situacionInicial() }), ...r };
      filas.set(v.id, structuredClone(v));
      return v;
    },
    async guardarSituacion(v, entidades) {
      const previo = filas.get(v.id);
      if (!previo) return;
      const { clienteId, placa, tipoVehiculo, estadoRegistro, holograma, discapacidad } = previo;
      const nuevo = structuredClone({ ...v, clienteId, placa, tipoVehiculo, estadoRegistro, holograma, discapacidad });
      // Igual que en MySQL: el detalle de multas solo cambia en las entidades indicadas.
      for (const [e, m] of Object.entries(nuevo.multas)) if (!entidades.includes(e)) m.multas = previo.multas[e]?.multas ?? [];
      filas.set(v.id, nuevo);
    },
    async obtener(clienteId, placa) { return copia(buscar(clienteId, placa)); },
    async obtenerPorId(id) { return copia(filas.get(id)); },
    async listarCliente(clienteId) { return filtrar((v) => v.clienteId === clienteId).sort((a, b) => a.placa.localeCompare(b.placa)); },
    async listarAutos() {
      return filtrar((v) => v.tipoVehiculo === 'auto')
        .map((v) => ({ clienteId: v.clienteId, placa: v.placa, holograma: /** @type {string} */ (v.holograma), discapacidad: v.discapacidad }));
    },
    async listarPorPlaca(placa) { return filtrar((v) => v.placa === placa); },
    async idsSinSincronizarDesde(antesDe) {
      return filtrar((v) => !v.sincronizadoEn || new Date(v.sincronizadoEn) < antesDe).map((v) => v.id);
    },
    async listarConError(codigo) { return filtrar((v) => Object.values(v.errores).some((e) => e.codigo === codigo)); },
    async eliminar(clienteId, placa) {
      const v = buscar(clienteId, placa);
      if (!v) return false;
      for (const k of [...boletas.keys()]) if (k.startsWith(`${v.id}:`)) boletas.delete(k);
      return filas.delete(v.id);
    },
    async guardarBoleta(id, semestre, b, en) { boletas.set(`${id}:${semestre}`, { ...b, subidaEn: en.toISOString() }); },
    async boletasDe(ids, semestre) {
      return new Map(ids.flatMap((id) => {
        const b = boletas.get(`${id}:${semestre}`);
        return b ? [[id, { mime: b.mime, subidaEn: b.subidaEn }]] : [];
      }));
    },
    async obtenerBoleta(id, semestre) { return boletas.get(`${id}:${semestre}`) ?? null; },
  };
}
