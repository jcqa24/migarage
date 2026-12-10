import { describe, it, expect } from "vitest";
import { normalizePlate, normalizeInfraction } from "../src/domain/normalize-infraction.js";

describe("normalización de registros del sistema estatal", () => {
  it("normaliza placas", () => expect(normalizePlate("abc-123 ")).toBe("ABC123"));

  it("conserva la autoridad municipal dentro del registro estatal", () => {
    const item = normalizeInfraction({
      external_id: "x1", plate: "abc 123", description: "Prueba",
      issuing_authority_type: "municipal", issuing_authority_name: "Tránsito",
      municipality: "Cuernavaca"
    }, 1);
    expect(item.registryScope).toBe("state");
    expect(item.issuingAuthorityType).toBe("municipal");
    expect(item.municipality).toBe("Cuernavaca");
  });

  it("no inventa importe", () => {
    expect(normalizeInfraction({ plate: "ABC123", description: "Prueba" }, 1).amountMxn).toBeNull();
  });
});
