// Catálogo de periodos de verificación 2027.
// Agrega aquí SOLO periodos respaldados por una publicación oficial (campo `fuente` obligatorio).
// No reutilices fechas de 2026 como si fueran de 2027. Mientras esté vacío, la API responde 'pendiente'.
//
// Ejemplo de registro:
// {
//   entidad: 'CMX', anio: 2027, tiposVehiculo: ['particular'], terminaciones: ['5', '6'],
//   estatus: 'programada', inicio: '2027-01-01', fin: '2027-02-28', tipoPrograma: 'semestral',
//   fuente: 'Gaceta Oficial CDMX, <fecha y número>', mensaje: null,
// }

/** @type {import('../../dominio/PeriodoVerificacion.js').DatosPeriodo[]} */
export const PERIODOS_2027 = [];

/** Estados cuyo calendario atiende la API (aunque aún no tengan periodos cargados). */
export const ENTIDADES_SOPORTADAS = ['CMX'];
