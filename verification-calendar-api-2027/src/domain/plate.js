export function normalizePlate(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
export function getPlateEnding(normalizedPlate) {
  const digits = normalizedPlate.match(/\d/g);
  return digits?.length ? digits.at(-1) : null;
}
