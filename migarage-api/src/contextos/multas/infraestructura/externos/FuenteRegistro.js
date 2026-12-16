// Adaptador del puerto FuenteRegistro: lee las multas importadas de un estado (MySQL o memoria).

/**
 * @param {object} p
 * @param {{ estadoFuente: (e: string) => Promise<{ estado: any, ultimaSincronizacion: string | null } | null>, buscarPorPlaca: (e: string, placa: string) => Promise<import('../../dominio/importacion.js').FilaRegistro[]> }} p.registro
 * @param {string} p.entidad  clave ISO, p. ej. 'MOR'
 * @param {string} p.nombre
 * @returns {import('../../aplicacion/puertos.js').FuenteRegistro}
 */
export function crearFuenteRegistro({ registro, entidad, nombre }) {
  return {
    tipo: 'registro',
    nombre,
    async buscar(placa) {
      const [fuente, filas] = await Promise.all([registro.estadoFuente(entidad), registro.buscarPorPlaca(entidad, placa)]);
      return {
        estadoFuente: fuente?.estado ?? null,
        ultimaSincronizacion: fuente?.ultimaSincronizacion ?? null,
        multas: filas.map((f) => ({
          folio: f.folio, fecha: f.fecha, motivo: f.motivo, montoNumero: f.montoNumero, estatus: f.estatus,
          autoridad: f.autoridad, autoridadTipo: f.autoridadTipo, municipio: f.municipio,
        })),
      };
    },
  };
}
