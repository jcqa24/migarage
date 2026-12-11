import { calendars2027 } from '../data/calendars.js';
import { getPlateEnding } from './plate.js';

export function findVerificationPeriod({ state, plate, vehicleType, municipality = null }) {
  const ending = getPlateEnding(plate);
  const matching = calendars2027.filter(item =>
    item.stateCode === state &&
    item.year === 2027 &&
    item.vehicleTypes.includes(vehicleType) &&
    (item.municipality == null || item.municipality === municipality) &&
    (item.plateEndings.includes(ending) || item.plateEndings.includes('*'))
  );

  if (matching.length === 0) {
    return {
      status: 'pending',
      plateEnding: ending,
      period: null,
      programType: null,
      source: null,
      message: 'No hay un periodo 2027 cargado y validado para estos criterios. Esto no significa que el vehículo esté exento.'
    };
  }

  const item = matching[0];
  return {
    status: item.status,
    plateEnding: ending,
    period: item.startDate && item.endDate ? { start: item.startDate, end: item.endDate } : null,
    programType: item.programType,
    source: item.source,
    message: item.message ?? null
  };
}
