// Regresión del parser de la SAF con respuestas reales del portal (sin multas), guardadas con DEBUG_HTML_DIR.
// Cuando haya una muestra real con multas, agrégala aquí: el resto de las pruebas usa un portal simulado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { interpretar } from '../../src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js';

const muestra = (nombre) => JSON.parse(readFileSync(new URL(`./muestras/${nombre}.json`, import.meta.url), 'utf8'));

test('portal real: vehículo registrado sin adeudos', () => {
  const j = muestra('portal-sin-adeudos');
  assert.equal(j.status, 'valido');
  const r = interpretar(j.html, 'A12BCD');
  assert.equal(r.total_multas, 0);
  assert.equal(r.infracciones.detalle_completo, true);
  assert.equal(r.tenencia_detalle.estado, 'sin_adeudos');
  assert.equal(r.tarjeta_circulacion.estatus, 'Vigente');
  assert.equal(r.fotocivicas_puntos, 10);
});

test('portal real: placa que no está en el padrón', () => {
  const r = interpretar(muestra('portal-no-localizada').html, 'ABE123');
  assert.equal(r.total_multas, 0);
  assert.equal(r.tenencia_detalle.estado, 'no_localizada');
  assert.equal(r.tarjeta_circulacion.estatus, 'No localizada');
});
