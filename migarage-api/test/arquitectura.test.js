// Reglas de dependencia de la arquitectura hexagonal. Sustituye lo que en TypeScript
// vigilaría el compilador: si alguien rompe una capa, esta prueba falla.
//
//   dominio/          solo importa dominio/ de su contexto o de compartido/. Nada de paquetes ni node:.
//   aplicacion/       importa dominio/ y aplicacion/ de su contexto o de compartido/. Nada de paquetes.
//   infraestructura/  puede importar lo que necesite.
//   Ningún dominio/ ni aplicacion/ importa otro contexto: eso se conecta en infraestructura o en composicion.js.
//   Fuera de compartido/ y contextos/ solo hay puntos de arranque (ARRANQUE).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** Ubica un archivo (ruta relativa a src/, con /) en su contexto y capa. */
export function ubicar(rel) {
  const p = rel.split('/');
  if (p[0] === 'compartido') return { contexto: 'compartido', capa: p[1] };
  if (p[0] === 'contextos') return { contexto: p[1], capa: p[2] };
  return { contexto: null, capa: null }; // arranque: app.js, composicion.js, server.js...
}

/**
 * Devuelve el motivo si el import viola una regla, o null si está permitido.
 * @param {string} origen ruta relativa a src/ del archivo que importa
 * @param {string} especificador lo que va entre comillas en el import
 */
export function violacion(origen, especificador) {
  const de = ubicar(origen);
  if (de.capa !== 'dominio' && de.capa !== 'aplicacion') return null;
  if (!especificador.startsWith('.')) return `${de.capa}/ no puede importar el paquete "${especificador}"`;
  const destino = path.posix.normalize(path.posix.join(path.posix.dirname(origen), especificador));
  const a = ubicar(destino);
  if (a.contexto === null) return `${de.capa}/ no puede importar código fuera de las capas (${destino})`;
  if (a.contexto !== de.contexto && a.contexto !== 'compartido') return `${de.capa}/ no puede importar otro contexto (${destino})`;
  const permitidas = de.capa === 'dominio' ? ['dominio'] : ['dominio', 'aplicacion'];
  if (!permitidas.includes(a.capa)) return `${de.capa}/ no puede importar ${a.capa ?? 'código fuera de las capas'} (${destino})`;
  return null;
}

const IMPORTS = /(?:^|[\s;])(?:import|export)\s[^'"`]*?from\s*['"]([^'"]+)['"]|(?:^|[\s;])import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
/** @param {string} codigo */
export const especificadores = (codigo) => [...codigo.matchAll(IMPORTS)].map((m) => m[1] ?? m[2] ?? m[3]);

/** @param {string} dir @returns {Promise<string[]>} */
async function archivosJs(dir) {
  const entradas = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entradas.filter((e) => e.isFile() && e.name.endsWith('.js')).map((e) => path.join(e.parentPath, e.name));
}

test('las reglas detectan violaciones (prueba de la propia regla)', () => {
  const dom = 'contextos/circulacion/dominio/Regla.js';
  const app = 'contextos/circulacion/aplicacion/EvaluarCirculacion.js';
  assert.equal(violacion(dom, './Calendario.js'), null);
  assert.equal(violacion(dom, '../../../compartido/dominio/Placa.js'), null);
  assert.match(violacion(dom, 'express'), /paquete/);
  assert.match(violacion(dom, 'node:crypto'), /paquete/);
  assert.match(violacion(dom, '../aplicacion/x.js'), /no puede importar aplicacion/);
  assert.match(violacion(dom, '../../infracciones/dominio/Multa.js'), /otro contexto/);
  assert.equal(violacion(app, '../dominio/Regla.js'), null);
  assert.equal(violacion(app, './puertos.js'), null);
  assert.match(violacion(app, '../infraestructura/repo-mysql.js'), /no puede importar infraestructura/);
  assert.match(violacion(app, '../../../comun/errores.js'), /fuera de las capas/);
  assert.match(violacion(app, 'mysql2/promise'), /paquete/);
  assert.equal(violacion('contextos/circulacion/infraestructura/http/rutas.js', 'express'), null);
  assert.equal(violacion('app.js', 'express'), null);
  assert.match(violacion(dom, '../../../compartido/infraestructura/limite.js'), /no puede importar infraestructura/);
  assert.deepEqual(
    especificadores(`import a from './a.js';\nimport { b,\n c } from "../b.js";\nexport * from './c.js';\nimport './d.js';\nconst e = await import('./e.js');`),
    ['./a.js', '../b.js', './c.js', './d.js', './e.js'],
  );
});

test('dominio/ y aplicacion/ respetan las reglas de dependencia', async () => {
  const archivos = [...await archivosJs(path.join(SRC, 'compartido')), ...await archivosJs(path.join(SRC, 'contextos'))];
  assert.ok(archivos.length > 0, 'no se encontraron archivos en compartido/ ni contextos/');
  const errores = [];
  for (const archivo of archivos) {
    const rel = path.relative(SRC, archivo).split(path.sep).join('/');
    for (const esp of especificadores(await readFile(archivo, 'utf8'))) {
      const motivo = violacion(rel, esp);
      if (motivo) errores.push(`${rel}: ${motivo}`);
    }
  }
  assert.deepEqual(errores, []);
});

const ARRANQUE = ['app.js', 'composicion.js', 'migrar.js', 'server-demo.js', 'server.js'];

test('todo el código vive en compartido/ o contextos/, salvo el arranque', async () => {
  const sueltos = (await archivosJs(SRC))
    .map((a) => path.relative(SRC, a).split(path.sep).join('/'))
    .filter((rel) => ubicar(rel).contexto === null && !ARRANQUE.includes(rel));
  assert.deepEqual(sueltos, []);
});
