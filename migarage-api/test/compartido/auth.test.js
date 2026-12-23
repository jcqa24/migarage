import test from 'node:test';
import assert from 'node:assert/strict';
import { crearAuthBearer } from '../../src/compartido/infraestructura/http/auth.js';

test('AUTH_DESACTIVADA: entra sin token como el cliente de prueba', () => {
  const req = { get: () => undefined };
  let paso = false;
  crearAuthBearer({ secreto: 's', desactivada: true, clientePrueba: '7', produccion: false })(req, {}, () => { paso = true; });
  assert.ok(paso);
  assert.deepEqual(req.usuario, { sub: '7', tipo_usuario: 'contribuyente' });
});

test('AUTH_DESACTIVADA no arranca en producción', () => {
  assert.throws(() => crearAuthBearer({ secreto: 's', desactivada: true, produccion: true }), /AUTH_DESACTIVADA/);
});
