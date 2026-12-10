export function normalizePlate(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const authorityTypes = new Set(["state", "municipal", "federal", "unknown"]);

export function normalizeInfraction(row, sourceId) {
  const authorityType = String(row.issuing_authority_type ?? "unknown").toLowerCase();
  return {
    sourceId,
    externalId: row.external_id ? String(row.external_id).trim() : null,
    folio: row.folio ? String(row.folio).trim() : null,
    plate: normalizePlate(row.plate),
    description: String(row.description ?? "Descripción no disponible").trim(),
    amountMxn: row.amount_mxn === "" || row.amount_mxn == null ? null : Number(row.amount_mxn),
    occurredAt: row.occurred_at || null,
    status: String(row.status || "unknown").toLowerCase(),
    registryScope: "state",
    issuingAuthorityType: authorityTypes.has(authorityType) ? authorityType : "unknown",
    issuingAuthorityName: row.issuing_authority_name ? String(row.issuing_authority_name).trim() : null,
    municipality: row.municipality ? String(row.municipality).trim() : null
  };
}
