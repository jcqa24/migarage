// Adaptador en memoria del puerto RepositorioCirculacion: mismo contrato que el de MySQL.
// Se usa en tests y en el modo demo.
import { REGLAS_DEFAULT } from '../../dominio/reglas.js';

/** @returns {import('../../aplicacion/puertos.js').RepositorioCirculacion} */
export function crearRepositorioCirculacionMemoria({ vehiculos = [], contingencias = [], suspensiones = [], reglas = REGLAS_DEFAULT } = {}) {
  let R = structuredClone(reglas);
  const V = new Map(vehiculos.map((v) => [v.placa, { discapacidad: false, ...v }]));
  const C = new Map(contingencias.map((c) => [c.fecha, { fuente: 'manual', notas: null, ...c }]));
  const S = new Map(suspensiones.map((s) => [s.fecha, s]));
  const entre = (m, desde, hasta) => [...m.values()].filter((x) => x.fecha >= desde && x.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));

  return {
    async obtenerVehiculo(placa) { return V.get(placa) ?? null; },
    async guardarVehiculo(v) { V.set(v.placa, { ...v, discapacidad: Boolean(v.discapacidad) }); return V.get(v.placa); },
    async eliminarVehiculo(placa) { return V.delete(placa); },

    async contingenciasEntre(desde, hasta) { return entre(C, desde, hasta); },
    /** Si respetarManual=true y ya hay una contingencia manual en esa fecha, no la toca. */
    async guardarContingencia(c, { respetarManual = false } = {}) {
      const prev = C.get(c.fecha);
      if (respetarManual && prev?.fuente === 'manual') return false;
      C.set(c.fecha, { notas: null, ...c });
      return true;
    },
    async eliminarContingencia(fecha, { soloFuente } = {}) {
      const prev = C.get(fecha);
      if (!prev || (soloFuente && prev.fuente !== soloFuente)) return false;
      return C.delete(fecha);
    },

    async suspensionesEntre(desde, hasta) { return entre(S, desde, hasta); },
    async guardarSuspension(s) { S.set(s.fecha, s); return s; },
    async eliminarSuspension(fecha) { return S.delete(fecha); },

    async obtenerReglas() { return structuredClone(R); },
    async guardarReglas(r) { R = structuredClone(r); return structuredClone(R); },
  };
}
