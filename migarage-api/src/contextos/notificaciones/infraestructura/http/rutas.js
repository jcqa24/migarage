// Adaptador de entrada HTTP: /v1/notificaciones/admin (X-Admin-Key).
import express from 'express';

/** @param {ReturnType<typeof import('../../aplicacion/casos-de-uso.js').crearCasosNotificaciones>} casos */
export function crearRutasAdmin(casos) {
  const router = express.Router();
  const cliente = (/** @type {unknown} */ x) => (x === undefined || x === null || x === '' ? undefined : String(x));

  // Vista previa: qué se le diría hoy a cada cliente. No envía nada. ?cliente_id= para uno solo
  router.get('/circulacion', async (req, res) => {
    const { fecha, avisos } = await casos.vistaPrevia({ clienteId: cliente(req.query.cliente_id) });
    res.json({
      fecha, activas: casos.activas(), total: avisos.length,
      datos: avisos.map((a) => ({ cliente_id: a.clienteId, ...a.aviso, telefonos: a.telefonos })),
    });
  });

  // Envía ahora. Body: { cliente_id } para uno solo, o { todos: true }: hay que decirlo para no avisar a todos por error
  router.post('/circulacion', async (req, res) => {
    const clienteId = cliente(req.body?.cliente_id);
    if (clienteId === undefined && req.body?.todos !== true) {
      return res.status(400).json({ error: { codigo: 'DESTINO_REQUERIDO', mensaje: 'Envía "cliente_id", o "todos": true.' } });
    }
    const r = await casos.enviarCirculacion({ clienteId });
    res.json({ fecha: r.fecha, clientes: r.clientes, enviados: r.enviados, ya_enviados: r.yaEnviados, sin_telefono: r.sinTelefono, fallidos: r.fallidos });
  });
  return router;
}
