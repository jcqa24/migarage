import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { crearMockPortal } from './mock-portal.js';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearFuenteCdmx } from '../../src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioConsultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RepositorioConsultasMemoria.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';

const SECRETO = 'secreto-de-prueba';
const tokenDe = (sub) => jwt.sign({ sub }, SECRETO, { expiresIn: '5m' });
let portal, api, base, repoMultas;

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
  repoMultas = crearRepositorioConsultasMemoria();
  api = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba({ repositorioConsultas: repoMultas, fuentes: { CMX: crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${pp}` }) }, consultasPorMinuto: 6 }),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
    paginaPrueba: true,
  }).listen(0);
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => {
  portal.close();
  api.close();
});

const post = (p, b, sub = 'u1') =>
  fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDe(sub)}` }, body: JSON.stringify(b) });
const get = (p, sub = 'u1') => fetch(base + p, { headers: { Authorization: `Bearer ${tokenDe(sub)}` } });

test('requiere bearer token', async () => {
  const r = await fetch(base + '/v1/multas/consultas', { method: 'POST', headers: { 'X-API-Key': 'x' }, body: '{}' });
  assert.equal(r.status, 401);
});

test('valida placa y estado', async () => {
  assert.equal((await post('/v1/multas/consultas', { placa: 'A-1' })).status, 400);
  const r = await post('/v1/multas/consultas', { placa: 'ABC1234', estado: 'oaxaca' });
  assert.equal((await r.json()).error.codigo, 'ESTADO_NO_SOPORTADO');
});

test('flujo completo con multas, captcha incorrecto, dueño de la consulta y caché', async () => {
  const r1 = await post('/v1/multas/consultas', { placa: 'abc-1234' });
  assert.equal(r1.status, 202);
  const j1 = await r1.json();
  assert.equal(j1.estatus, 'requiere_captcha');
  assert.ok(j1.captcha.base64.length > 10);

  // Otro usuario no puede continuar la consulta
  const ajeno = await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'K7P2Q' }, 'u2');
  assert.equal(ajeno.status, 404);

  const mal = await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'XXXXX' });
  assert.equal(mal.status, 422);
  const jm = await mal.json();
  assert.equal(jm.error.codigo, 'CAPTCHA_INCORRECTO');
  assert.equal(jm.estatus, 'requiere_captcha'); // trae CAPTCHA nuevo

  const ok = await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'K7P2Q' });
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.placa, 'ABC1234');
  assert.equal(j.estado, 'CMX');
  assert.equal(j.cobertura, 'completa');
  assert.equal(j.mensaje_cobertura, null);
  assert.equal(j.total_multas, 2);
  assert.equal(j.monto_total, 3394.2);
  assert.equal(j.multas[0].folio, '03123456');
  assert.equal(j.multas[1].estatus, 'NO PAGADA');
  assert.equal(repoMultas.historial.at(-1).usuario, 'u:u1');

  // El mismo día, cualquier usuario recibe el resultado guardado sin CAPTCHA ni ir al portal,
  // aunque pida "forzar" (ya no existe).
  const c = await post('/v1/multas/consultas', { placa: 'ABC1234', forzar: true }, 'otro');
  assert.equal(c.status, 200);
  const jc = await c.json();
  assert.equal(jc.desde_cache, true);
  assert.equal(jc.total_multas, 2);

  const g = await get('/v1/multas/ABC1234');
  assert.equal(g.status, 200);
  assert.equal((await g.json()).total_multas, 2);
});

test('GET sin consultas previas -> 404', async () => {
  const r = await get('/v1/multas/NUEVA123');
  assert.equal(r.status, 404);
  assert.equal((await r.json()).error.codigo, 'SIN_CONSULTAS');
});

test('placa sin multas', async () => {
  const j1 = await (await post('/v1/multas/consultas', { placa: 'ZZZ9999' })).json();
  const j = await (await post(`/v1/multas/consultas/${j1.consulta_id}/captcha`, { captcha: 'K7P2Q' })).json();
  assert.equal(j.total_multas, 0);
  assert.deepEqual(j.multas, []);
});

test('límite de consultas nuevas por usuario', async () => {
  let ultimo;
  for (let i = 0; i < 8; i++) ultimo = await post('/v1/multas/consultas', { placa: 'LIM0001' }, 'u3');
  assert.equal(ultimo.status, 429);
  assert.equal((await ultimo.json()).error.codigo, 'DEMASIADAS_PETICIONES');
  // otro usuario no se ve afectado
  assert.equal((await post('/v1/multas/consultas', { placa: 'LIM0001' }, 'u4')).status, 202);
});

test('sirve la página de prueba en desarrollo', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Migarage · Consulta vehicular/);
});
