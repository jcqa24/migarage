// Ejecuta las migraciones de BD/Juan (usa las variables DB_* del .env).
//   npm run db:up                 -> aplica todos los *_up.sql en orden de fecha
//   npm run db:down -- <prefijo>  -> aplica el *_down.sql de una migración, p. ej.
//                                    npm run db:down -- 2026_11_30_crear_tablas_reglas
import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { crearPool } from './compartido/infraestructura/mysql/pool.js';

export const DIR_MIGRACIONES = new URL('../BD/Juan/', import.meta.url);

export async function listarMigraciones(sufijo) {
  return (await readdir(DIR_MIGRACIONES)).filter((f) => f.endsWith(`_${sufijo}.sql`)).sort();
}

export async function aplicar(pool, archivo) {
  await pool.query(await readFile(new URL(archivo, DIR_MIGRACIONES), 'utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [accion, nombre] = process.argv.slice(2);
  const pool = crearPool({ multipleStatements: true });
  try {
    if (accion === 'up') {
      for (const f of await listarMigraciones('up')) {
        await aplicar(pool, f);
        console.log(`✔ ${f}`);
      }
    } else if (accion === 'down') {
      if (!nombre) throw new Error('Indica la migración: npm run db:down -- AAAA_MM_DD_nombre');
      const f = `${nombre.replace(/_(up|down)(\.sql)?$/, '')}_down.sql`;
      await aplicar(pool, f);
      console.log(`✔ ${f}`);
    } else {
      throw new Error('Uso: node src/migrar.js up | down <AAAA_MM_DD_nombre>');
    }
  } finally {
    await pool.end();
  }
}
