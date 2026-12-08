import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { crearMockPortal } from './mock-portal.js';
import { crearApp } from '../src/app.js';
import { crearFuenteCdmx } from '../src/fuentes/cdmx.js';

let portal, api, base;

before(async () => {
  portal = crearMockPortal({
    multasPorPlaca: {
      ABC1234: [
        ['03123456', '12/09/2026', 'Estacionarse en lugar prohibido', 'Art. 30 Fr. I RTCDMX', '20 UMA', '$2,262.80', 'NO PAGADA'],
        ['03123999', '02/10/2026', 'No respetar semáforo en rojo', 'Art. 9 Fr. II RTCDMX', '10 UMA', '$1,131.40', 'NO PAGADA'],
      ],
    },
  }).listen(0);
  const pp = portal.address().port;
  api = crearApp({ fuentes: { cdmx: crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${pp}` }) }, apiKeys: ['secreta'] }).listen(0);
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => {
  portal.close();
  api.close();
});

const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': 'secreta' }, body: JSON.stringify(b) });

test('requiere API key', async () => {
  const r = await fetch(base + '/v1/multas/consultas', { method: 'POST', body: '{}' });
  assert.equal(r.status, 401);
});

test('valida placa', async () => {
  const r = await post('/v1/multas/consultas', { placa: 'A-1' });
  assert.equal(r.status, 400);
});

test('flujo completo con multas, captcha incorrecto y cache', async () => {
  const r1 = await post('/v1/multas/consultas', { placa: 'abc-1234' });
  assert.equal(r1.status, 202);
  const j1 = await r1.json();
  assert.equal(j1.estatus, 'requiere_captcha');
  assert.ok(j1.captcha.base64.length > 10);

  const mal = await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'XXXXX' });
  assert.equal(mal.status, 422);
  const jm = await mal.json();
  assert.equal(jm.error.codigo, 'CAPTCHA_INCORRECTO');
  assert.equal(jm.estatus, 'requiere_captcha'); // trae CAPTCHA nuevo

  const ok = await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'K7P2Q' });
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.placa, 'ABC1234');
  assert.equal(j.total_multas, 2);
  assert.equal(j.monto_total, 3394.2);
  assert.equal(j.multas[0].folio, '03123456');
  assert.equal(j.multas[0].motivo, 'Estacionarse en lugar prohibido');
  assert.equal(j.multas[1].estatus, 'NO PAGADA');

  const c = await post('/v1/multas/consultas', { placa: 'ABC1234' });
  assert.equal(c.status, 200);
  assert.equal((await c.json()).desde_cache, true);
});

test('placa sin multas', async () => {
  const j1 = await (await post('/v1/multas/consultas', { placa: 'ZZZ9999' })).json();
  const j = await (await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'K7P2Q' })).json();
  assert.equal(j.total_multas, 0);
  assert.deepEqual(j.multas, []);
});

test('sirve la página de prueba sin API key', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Consulta de multas CDMX/);
});
