// Adaptador de salida: lee los autos de flota y su circulación de hoy en el mismo proceso.

/**
 * @param {object} p
 * @param {ReturnType<typeof import('../../flota/aplicacion/casos-de-uso.js').crearCasosFlota>} p.flota
 * @param {ReturnType<typeof import('../../circulacion/aplicacion/casos-de-uso.js').crearCasosCirculacion>} p.circulacion
 * @returns {import('../aplicacion/puertos.js').ConsultorAutos}
 */
export function consultorAutos({ flota, circulacion }) {
  return {
    registrados: () => flota.autosRegistrados(),
    async circulacion({ placa, holograma, discapacidad }, fecha) {
      const r = await circulacion.consultarCirculacion({ placa, holograma, discapacidad, fecha });
      return {
        placa,
        circula: !r.restriccionEnElDia, // el día completo, no la hora en que se manda el aviso
        horario: r.horarioRestriccion,
        contingencia: r.contingencia?.fase ?? null,
        suspension: r.programaSuspendido,
      };
    },
  };
}
