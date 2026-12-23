// Catálogo de periodos de verificación 2026 de la Ciudad de México, capturado de la Tabla 1
// ("Calendario de Verificación") de los dos programas semestrales publicados en la Gaceta Oficial.
// La tabla es la misma para particulares, transporte público y carga.
// No incluye la "Ampliación del Calendario de Verificación" (15 días extra con condiciones).

const SEMESTRE_1 = 'Gaceta Oficial de la Ciudad de México No. 1770, 2 de enero de 2026: Programa de Verificación Vehicular Obligatoria para el Primer Semestre del año 2026, Tabla 1';
const SEMESTRE_2 = 'Gaceta Oficial de la Ciudad de México No. 1892, 1 de julio de 2026: Programa de Verificación Vehicular Obligatoria para el Segundo Semestre del año 2026, Tabla 1';
const MENSAJE = 'Con holograma "00" vigente no se verifica en este semestre (numeral 5.1 del programa).';

/** @param {string[]} terminaciones @param {string} inicio @param {string} fin @param {string} fuente */
const periodo = (terminaciones, inicio, fin, fuente) => ({
  entidad: 'CMX',
  anio: 2026,
  tiposVehiculo: ['particular', 'transporte_publico', 'carga'],
  terminaciones,
  estatus: /** @type {const} */ ('programada'),
  inicio,
  fin,
  tipoPrograma: 'semestral',
  fuente,
  mensaje: MENSAJE,
});

/** @type {import('../../dominio/PeriodoVerificacion.js').DatosPeriodo[]} */
export const PERIODOS_2026 = [
  // Primer semestre. El programa entró en vigor el 5 de enero (tabla: "Enero y febrero").
  periodo(['5', '6'], '2026-01-05', '2026-02-28', SEMESTRE_1), // amarillo
  periodo(['7', '8'], '2026-02-01', '2026-03-31', SEMESTRE_1), // rosa
  periodo(['3', '4'], '2026-03-01', '2026-04-30', SEMESTRE_1), // rojo
  periodo(['1', '2'], '2026-04-01', '2026-05-31', SEMESTRE_1), // verde
  periodo(['9', '0'], '2026-05-01', '2026-06-30', SEMESTRE_1), // azul
  // Segundo semestre.
  periodo(['5', '6'], '2026-07-01', '2026-08-31', SEMESTRE_2), // amarillo
  periodo(['7', '8'], '2026-08-01', '2026-09-30', SEMESTRE_2), // rosa
  periodo(['3', '4'], '2026-09-01', '2026-10-31', SEMESTRE_2), // rojo
  periodo(['1', '2'], '2026-10-01', '2026-11-30', SEMESTRE_2), // verde
  periodo(['9', '0'], '2026-11-01', '2026-12-31', SEMESTRE_2), // azul
];
