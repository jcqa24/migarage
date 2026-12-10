export async function findByPlate(pool, plate) {
  const [rows] = await pool.execute(
    `SELECT i.folio, i.plate_normalized AS plate, i.description,
            i.amount_mxn AS amountMxn, i.occurred_at AS occurredAt,
            i.status, i.registry_scope AS registryScope,
            i.issuing_authority_type AS issuingAuthorityType,
            i.issuing_authority_name AS issuingAuthorityName,
            i.municipality, s.source_key AS sourceKey
       FROM infractions i
       JOIN sources s ON s.id = i.source_id
      WHERE i.plate_normalized = ?
      ORDER BY i.occurred_at DESC, i.id DESC`,
    [plate]
  );
  return rows;
}

export async function getSourceStatus(pool) {
  const [rows] = await pool.execute(
    `SELECT source_key AS id, name, status, last_successful_sync AS lastSuccessfulSync
       FROM sources WHERE source_key = ? LIMIT 1`,
    ["morelos-state-system"]
  );
  return rows[0] ?? null;
}
