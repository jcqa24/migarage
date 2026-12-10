import { createPool } from "../config/database.js";
import { findByPlate, getSourceStatus } from "../repositories/infractions-repository.js";

let pool;
function db() {
  if (!pool) pool = createPool();
  return pool;
}

export async function getInfractionsByPlate(plate) {
  try {
    const [source, results] = await Promise.all([
      getSourceStatus(db()),
      findByPlate(db(), plate)
    ]);

    if (!source || source.status !== "available") {
      return {
        plate,
        registryScope: "state",
        coverage: results.length ? "partial" : "unavailable",
        results,
        sources: [source ?? {
          id: "morelos-state-system",
          name: "Sistema estatal de infracciones de Morelos",
          status: "not_configured",
          lastSuccessfulSync: null
        }],
        message: "La fuente estatal no tiene una sincronización validada. No se puede confirmar la ausencia de infracciones.",
        checkedAt: new Date().toISOString()
      };
    }

    return {
      plate,
      registryScope: "state",
      coverage: "complete",
      results,
      sources: [source],
      message: results.length ? "Registros encontrados en la fuente estatal." : "No se encontraron registros en la última sincronización disponible de la fuente estatal.",
      checkedAt: new Date().toISOString()
    };
  } catch (error) {
    return {
      plate,
      registryScope: "state",
      coverage: "unavailable",
      results: [],
      sources: [{ id: "morelos-state-system", status: "error" }],
      message: "No fue posible consultar la base de datos.",
      checkedAt: new Date().toISOString()
    };
  }
}
