// Adaptadores de salida: implementan los puertos de flota llamando en el mismo proceso
// a los casos de uso de circulación, multas, REPUVE y verificación.

/** Identidad con la que la sincronización y los operadores usan los otros contextos. */
const USUARIO = 'sistema:flota';
const DIAS = 30;

/**
 * @param {ReturnType<typeof import('../../circulacion/aplicacion/casos-de-uso.js').crearCasosCirculacion>} casos
 * @returns {import('../aplicacion/puertos.js').ConsultorNoCircula}
 */
export function consultorNoCircula(casos) {
  return {
    async calcular({ placa, holograma, discapacidad }) {
      const r = await casos.calcularDiasNoCircula({ placa, holograma, discapacidad, dias: DIAS });
      return {
        dia: r.regla.dia_entre_semana ?? null,
        sabados: r.regla.sabados ?? null,
        descripcion: r.regla.descripcion,
        desde: r.desde,
        hasta: r.hasta,
        fechas: r.diasNoCircula.map(({ fecha, dia }) => ({ fecha, dia })),
      };
    },
  };
}

/**
 * @param {ReturnType<typeof import('../../multas/aplicacion/casos-de-uso.js').crearCasosMultas>} casos
 * @returns {import('../aplicacion/puertos.js').ConsultorMultas}
 */
export function consultorMultas(casos) {
  /** @param {Awaited<ReturnType<typeof casos.iniciarConsulta>>} r */
  const traducir = (r) => (r.estatus === 'completada' ? { estatus: r.estatus, documento: r.resultado } : r);
  return {
    consultar: async ({ entidad, placa }) => traducir(await casos.iniciarConsulta({ estado: entidad, placa, usuario: USUARIO })),
    resolverCaptcha: async (d) => traducir(await casos.resolverCaptcha({ ...d, usuario: USUARIO })),
  };
}

/**
 * @param {ReturnType<typeof import('../../repuve/aplicacion/casos-de-uso.js').crearCasosRepuve>} casos
 * @returns {import('../aplicacion/puertos.js').ConsultorRepuve}
 */
export function consultorRepuve(casos) {
  return {
    async consultar(placa) {
      const r = await casos.consultar({ tipo: 'placa', valor: placa, usuario: USUARIO });
      return {
        estatus: /** @type {'completada'|'no_encontrado'} */ (r.estatus),
        vehiculo: r.vehiculo, alertas: r.alertas, mensaje: r.mensaje, consultadoEn: r.actualizadoEn,
      };
    },
  };
}

/**
 * El calendario de CDMX es el mismo para particulares, transporte público y carga; flota solo distingue auto y moto.
 * @param {ReturnType<typeof import('../../verificacion/aplicacion/casos-de-uso.js').crearCasosVerificacion>} casos
 * @returns {import('../aplicacion/puertos.js').ConsultorVerificacion}
 */
export function consultorVerificacion(casos) {
  return {
    async consultar({ placa, estadoRegistro }) {
      const { anio, verificacion: v } = await casos.consultarCalendario({ estado: estadoRegistro, placa, tipoVehiculo: 'particular' });
      return { estatus: v.estatus, anio, periodo: v.periodo, tipoPrograma: v.tipoPrograma, fuente: v.fuente, mensaje: v.mensaje };
    },
  };
}
