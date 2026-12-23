// Multas en vivo (portal SAF CDMX): como máximo una consulta al portal por placa y día de CDMX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearCasosMultas } from '../../src/contextos/multas/aplicacion/casos-de-uso.js';
import { crearRepositorioConsultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RepositorioConsultasMemoria.js';
import { crearAlmacenPendientesMemoria } from '../../src/contextos/multas/infraestructura/almacen-pendientes.js';

function escenario() {
  const portal = { sesiones: 0, consultas: 0 };
  const reloj = { ahora: new Date('2026-12-21T15:00:00Z') }; // 09:00 en CDMX
  let n = 0;
  const casos = crearCasosMultas({
    fuentes: {
      CMX: {
        tipo: 'interactiva',
        nombre: 'Portal de prueba',
        async iniciar() { portal.sesiones++; return { sesion: {}, captcha: { mime: 'image/png', base64: 'AAAA' } }; },
        async consultar() { portal.consultas++; return { multas: [], totalMultas: 0, montoTotal: 0 }; },
      },
    },
    repositorioConsultas: crearRepositorioConsultasMemoria(),
    pendientes: crearAlmacenPendientesMemoria(60_000),
    generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    ttlSesionMs: 60_000,
    ahora: () => reloj.ahora,
  });
  return { casos, portal, reloj };
}

test('el mismo día no se vuelve al portal; después de medianoche de CDMX, sí', async () => {
  const { casos, portal, reloj } = escenario();
  const p1 = await casos.iniciarConsulta({ placa: 'ABC1234', usuario: 'a' });
  assert.equal(p1.estatus, 'requiere_captcha');
  const ok = await casos.resolverCaptcha({ consultaId: p1.consultaId, captcha: 'K', usuario: 'a' });
  assert.equal(ok.estatus, 'completada');
  assert.deepEqual(portal, { sesiones: 1, consultas: 1 });

  reloj.ahora = new Date('2026-12-22T05:59:00Z'); // 23:59 del mismo día en CDMX
  const otra = await casos.iniciarConsulta({ placa: 'abc-1234', usuario: 'b' });
  assert.equal(otra.estatus, 'completada');
  assert.equal(otra.desdeCache, true);
  assert.deepEqual(portal, { sesiones: 1, consultas: 1 });

  reloj.ahora = new Date('2026-12-22T06:00:00Z'); // 00:00 del día siguiente en CDMX
  const nueva = await casos.iniciarConsulta({ placa: 'ABC1234', usuario: 'b' });
  assert.equal(nueva.estatus, 'requiere_captcha');
  assert.equal(portal.sesiones, 2);
});

test('dos CAPTCHA abiertos de la misma placa: el segundo recibe el resultado del primero sin ir al portal', async () => {
  const { casos, portal } = escenario();
  const a = await casos.iniciarConsulta({ placa: 'ABC1234', usuario: 'a' });
  const b = await casos.iniciarConsulta({ placa: 'ABC1234', usuario: 'b' });
  await casos.resolverCaptcha({ consultaId: a.consultaId, captcha: 'K', usuario: 'a' });
  const rb = await casos.resolverCaptcha({ consultaId: b.consultaId, captcha: 'K', usuario: 'b' });
  assert.equal(rb.estatus, 'completada');
  assert.equal(rb.desdeCache, true);
  assert.equal(portal.consultas, 1);
  // la consulta pendiente de b ya no existe
  await assert.rejects(casos.resolverCaptcha({ consultaId: b.consultaId, captcha: 'K', usuario: 'b' }), { codigo: 'CONSULTA_NO_ENCONTRADA' });
});
