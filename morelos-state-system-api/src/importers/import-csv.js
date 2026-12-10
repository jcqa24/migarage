import "dotenv/config";
import { createReadStream } from "node:fs";
import { parse } from "csv-parse";
import { createPool } from "../config/database.js";
import { normalizeInfraction } from "../domain/normalize-infraction.js";

const filePath = process.env.CSV_IMPORT_PATH ?? "./data/incoming/infractions.csv";
const pool = createPool();
const sourceKey = "morelos-state-system";

async function main() {
  const connection = await pool.getConnection();
  let read = 0, inserted = 0, rejected = 0;
  try {
    const [sources] = await connection.execute(
      "SELECT id FROM sources WHERE source_key = ? LIMIT 1", [sourceKey]
    );
    if (!sources.length) throw new Error("No existe la fuente en la tabla sources. Ejecuta database/schema.sql.");
    const sourceId = sources[0].id;

    const [run] = await connection.execute(
      "INSERT INTO sync_runs (source_id, started_at, status) VALUES (?, NOW(), 'running')",
      [sourceId]
    );
    const runId = run.insertId;

    const parser = createReadStream(filePath).pipe(parse({
      columns: true, bom: true, skip_empty_lines: true, trim: true
    }));

    for await (const raw of parser) {
      read++;
      try {
        const item = normalizeInfraction(raw, sourceId);
        if (!item.plate || !item.description) throw new Error("Placa o descripción vacía");
        if (item.amountMxn !== null && (!Number.isFinite(item.amountMxn) || item.amountMxn < 0)) {
          throw new Error("Importe inválido");
        }

        await connection.execute(
          `INSERT INTO infractions
            (source_id, external_id, folio, plate_normalized, description, amount_mxn,
             occurred_at, status, registry_scope, issuing_authority_type,
             issuing_authority_name, municipality, source_updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'state', ?, ?, ?, NOW())
           ON DUPLICATE KEY UPDATE
             folio=VALUES(folio), plate_normalized=VALUES(plate_normalized),
             description=VALUES(description), amount_mxn=VALUES(amount_mxn),
             occurred_at=VALUES(occurred_at), status=VALUES(status),
             issuing_authority_type=VALUES(issuing_authority_type),
             issuing_authority_name=VALUES(issuing_authority_name),
             municipality=VALUES(municipality), source_updated_at=NOW()`,
          [item.sourceId, item.externalId, item.folio, item.plate, item.description,
           item.amountMxn, item.occurredAt, item.status, item.issuingAuthorityType,
           item.issuingAuthorityName, item.municipality]
        );
        inserted++;
      } catch (error) {
        rejected++;
        console.error(`Fila ${read} rechazada: ${error.message}`);
      }
    }

    const finalStatus = rejected === 0 ? "success" : (inserted > 0 ? "partial" : "failed");
    await connection.execute(
      "UPDATE sync_runs SET finished_at=NOW(), status=?, rows_read=?, rows_inserted=?, rows_rejected=? WHERE id=?",
      [finalStatus, read, inserted, rejected, runId]
    );

    if (finalStatus === "success" || finalStatus === "partial") {
      await connection.execute(
        "UPDATE sources SET status=?, last_successful_sync=NOW() WHERE id=?",
        [finalStatus === "success" ? "available" : "partial", sourceId]
      );
    } else {
      await connection.execute("UPDATE sources SET status='error' WHERE id=?", [sourceId]);
    }

    console.log(JSON.stringify({ runId, read, inserted, rejected, status: finalStatus }, null, 2));
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch(async (error) => {
  console.error("Falló la importación:", error.message);
  await pool.end();
  process.exitCode = 1;
});
