// Proveedor REPUVE falso para probar la API a mano (Postman). NO es el REPUVE real.
// Responde con el contrato de ejemplo de FuenteRepuveHttp y cuenta cuántas veces lo llaman,
// para comprobar que cada vehículo se consulta (y se pagaría) una sola vez al día.
//
//   node postman/proveedor-repuve-falso.js            (puerto 3999)
//   POST /consultar   lo que llama la API
//   GET  /llamadas    { total, por_valor: { ABC1234: 1, ... } }
//   POST /reiniciar   pone el contador en cero
import { createServer } from 'node:http';

const PUERTO = Number(process.env.PUERTO_PROVEEDOR || 3999);
/** @type {Record<string, number>} */
let porValor = {};

const responder = (res, status, cuerpo) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(cuerpo));
};

createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/llamadas') {
    return responder(res, 200, { total: Object.values(porValor).reduce((a, b) => a + b, 0), por_valor: porValor });
  }
  if (req.method === 'POST' && req.url === '/reiniciar') {
    porValor = {};
    return responder(res, 200, { ok: true });
  }
  if (req.method === 'POST' && req.url === '/consultar') {
    let cuerpo = '';
    req.on('data', (c) => { cuerpo += c; });
    req.on('end', () => {
      const { valor = '' } = JSON.parse(cuerpo || '{}');
      porValor[valor] = (porValor[valor] ?? 0) + 1;
      console.log(`[proveedor falso] consulta #${porValor[valor]} de ${valor}`);
      responder(res, 200, {
        status: 'completed',
        vehicle: { marca: 'Prueba', modelo: 'Proveedor falso' },
        alerts: [],
        message: 'Respuesta de prueba: no es un resultado del REPUVE.',
      });
    });
    return;
  }
  responder(res, 404, { message: 'no existe' });
}).listen(PUERTO, () => console.log(`Proveedor REPUVE falso en http://localhost:${PUERTO}`));
