// El operador teclea el CAPTCHA en la consola del servidor y la API responde directo con las multas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { crearMockPortal } from './mock-portal.js';
import { crearApp } from '../../src/app.js';
import { componerContextos } from '../../src/composicion.js';
import { crearFuenteCdmx } from '../../src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js';
import { crearResolutorCaptchaConsola } from '../../src/contextos/multas/infraestructura/consola/ResolutorCaptchaConsola.js';
import { crearRepositorioCirculacionMemoria } from '../../src/contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearModuloCirculacion } from '../../src/contextos/circulacion/infraestructura/modulo.js';
import { moduloMultasDePrueba } from '../apoyo/modulos.js';
import { crearAuthBearer, crearAuthAdmin } from '../../src/compartido/infraestructura/http/auth.js';

const SECRETO = 'secreto-de-prueba';
let portal, api, base, carpeta, entrada, salida;
/** Respuestas que "teclea" el operador, en orden. */
let respuestas = [];
let preguntas = 0;

before(async () => {
  portal = crearMockPortal({
    multasPorPlaca: { ABC1234: [['03123456', '12/09/2026', 'Estacionarse en lugar prohibido', 'Art. 30 Fr. I RTCDMX', '20 UMA', '$2,262.80', 'NO PAGADA']] },
  }).listen(0);
  carpeta = await mkdtemp(path.join(os.tmpdir(), 'captcha-prueba-'));
  entrada = new PassThrough();
  salida = new PassThrough();
  salida.setEncoding('utf8');
  salida.on('data', (t) => {
    if (t.includes('Texto (')) {
      preguntas++;
      setImmediate(() => entrada.write(`${respuestas.shift() ?? ''}\n`));
    }
  });
  const resolutorCaptcha = crearResolutorCaptchaConsola({ entrada, salida, carpeta, abrir: false });
  api = crearApp({
    contextos: componerContextos({
      circulacion: crearModuloCirculacion({ repositorio: crearRepositorioCirculacionMemoria() }),
      multas: moduloMultasDePrueba({
        fuentes: { CMX: crearFuenteCdmx({ baseUrl: `http://127.0.0.1:${portal.address().port}` }) },
        resolutorCaptcha,
        consultasPorMinuto: 10,
      }),
    }),
    authBearer: crearAuthBearer({ secreto: SECRETO }),
    authAdmin: crearAuthAdmin(['admin']),
  }).listen(0);
  base = `http://127.0.0.1:${api.address().port}`;
});
after(async () => {
  portal.close();
  api.close();
  entrada.end();
  await rm(carpeta, { recursive: true, force: true });
});

const consultar = (placa) => fetch(`${base}/v1/multas/consultas`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: 'u1' }, SECRETO)}` },
  body: JSON.stringify({ placa }),
});

test('el operador se equivoca, recibe una imagen nueva y la API responde 200 con las multas', async () => {
  respuestas = ['XXXXX', 'K7P2Q'];
  preguntas = 0;
  const r = await consultar('ABC1234');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.estatus, 'completada');
  assert.equal(j.total_multas, 1);
  assert.equal(j.multas[0].folio, '03123456');
  assert.equal(preguntas, 2);
  assert.deepEqual(await readdir(carpeta), []); // borra las imágenes al terminar
});

test('si el operador no contesta, la API devuelve el CAPTCHA al cliente como siempre', async () => {
  respuestas = [''];
  const r = await consultar('XYZ9876'); // otra placa: ABC1234 ya tiene resultado de hoy
  assert.equal(r.status, 202);
  const j = await r.json();
  assert.equal(j.estatus, 'requiere_captcha');
  assert.ok(j.captcha.base64.length > 10);
});
