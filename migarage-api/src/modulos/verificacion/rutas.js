import express from 'express';
import { normalizarPlaca } from '../../comun/placa.js';

const estados = [
  ['AGU','Aguascalientes'],['BCN','Baja California'],['BCS','Baja California Sur'],['CAM','Campeche'],
  ['CHP','Chiapas'],['CHH','Chihuahua'],['CMX','Ciudad de México'],['COA','Coahuila'],['COL','Colima'],
  ['DUR','Durango'],['GUA','Guanajuato'],['GRO','Guerrero'],['HID','Hidalgo'],['JAL','Jalisco'],
  ['MEX','Estado de México'],['MIC','Michoacán'],['MOR','Morelos'],['NAY','Nayarit'],['NLE','Nuevo León'],
  ['OAX','Oaxaca'],['PUE','Puebla'],['QUE','Querétaro'],['ROO','Quintana Roo'],['SLP','San Luis Potosí'],
  ['SIN','Sinaloa'],['SON','Sonora'],['TAB','Tabasco'],['TAM','Tamaulipas'],['TLA','Tlaxcala'],
  ['VER','Veracruz'],['YUC','Yucatán'],['ZAC','Zacatecas'],
].map(([code, name]) => ({ code, name }));

// Agrega aquí solo periodos 2027 respaldados por una fuente oficial.
const calendarios2027 = [];
const tiposVehiculo = new Set(['private', 'public_transport', 'cargo']);

function periodo({ state, plate, vehicleType, municipality }) {
  const terminacion = plate.match(/\d/g)?.at(-1) ?? null;
  const item = calendarios2027.find(x => x.stateCode === state && x.year === 2027
    && x.vehicleTypes.includes(vehicleType)
    && (x.municipality == null || x.municipality === municipality)
    && (x.plateEndings.includes(terminacion) || x.plateEndings.includes('*')));
  if (!item) return {
    status: 'pending', plateEnding: terminacion, period: null, programType: null, source: null,
    message: 'No hay un periodo 2027 cargado y validado para estos criterios. Esto no significa que el vehículo esté exento.',
  };
  return {
    status: item.status, plateEnding: terminacion,
    period: item.startDate && item.endDate ? { start: item.startDate, end: item.endDate } : null,
    programType: item.programType, source: item.source, message: item.message ?? null,
  };
}

export function crearModuloVerificacion() {
  const router = express.Router();
  router.get('/states', (_req, res) => res.json({ total: estados.length, data: estados }));
  router.get('/verification/calendar', (req, res) => {
    const stateCode = String(req.query.state ?? '').toUpperCase();
    const plate = normalizarPlaca(req.query.plate);
    const vehicleType = String(req.query.vehicleType ?? '');
    const municipality = req.query.municipality == null ? null : String(req.query.municipality).trim();
    if (!/^[A-Z]{3}$/.test(stateCode) || plate.length < 5 || plate.length > 10 || !tiposVehiculo.has(vehicleType)
      || (municipality !== null && (municipality.length < 2 || municipality.length > 120))) {
      return res.status(400).json({ error: 'Parámetros inválidos para consultar el calendario.' });
    }
    if (!/^[A-Z0-9]+$/.test(plate) || !/\d/.test(plate)) return res.status(400).json({ error: 'La placa debe contener entre 5 y 10 caracteres alfanuméricos.' });
    const state = estados.find(x => x.code === stateCode);
    if (!state) return res.status(404).json({ error: 'Estado de registro no reconocido.' });
    res.json({
      state: { code: state.code, name: state.name, basis: 'registration_state' },
      plate, vehicleType, municipality, year: 2027,
      verification: periodo({ state: state.code, plate, vehicleType, municipality }),
    });
  });
  return router;
}
