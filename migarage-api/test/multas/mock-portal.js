// Simula el portal de Finanzas: Laravel con cookie de sesión, CSRF y CAPTCHA de imagen.
import http from 'node:http';
import { randomBytes } from 'node:crypto';

export function crearMockPortal({ multasPorPlaca = {} } = {}) {
  const sesiones = new Map();
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

  const server = http.createServer((req, res) => {
    const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]));
    let sid = cookie.laravel_session;
    if (!sid || !sesiones.has(sid)) {
      sid = randomBytes(8).toString('hex');
      sesiones.set(sid, { csrf: randomBytes(12).toString('hex'), captcha: null });
    }
    const s = sesiones.get(sid);
    res.setHeader('Set-Cookie', [`laravel_session=${sid}; path=/; httponly`, `XSRF-TOKEN=${s.csrf}; path=/`]);
    const url = new URL(req.url, 'http://x');

    // Igual que el portal real: formulario sin action, el envío lo hace JS por AJAX
    if (req.method === 'GET' && url.pathname === '/consulta_adeudos') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<!doctype html><html><head><meta name="csrf-token" content="${s.csrf}"></head><body>
        <form class="kt-form" id="form_adeudos">
          <input type="text" id="inputPlaca" name="inputPlaca" value="">
          <span><img src="/captcha/flat?abc" ></span>
          <input id="captcha_code" type="text" name="captcha_code">
          <button type="submit">Buscar</button>
        </form></body></html>`);
    }
    if (req.method === 'GET' && url.pathname === '/captcha/flat') {
      s.captcha = 'K7P2Q';
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    if (req.method === 'POST' && url.pathname === '/consulta_adeudos/obtenAdeudos') {
      let d = '';
      req.on('data', (c) => (d += c));
      req.on('end', () => {
        const f = new URLSearchParams(d);
        if (req.headers['x-csrf-token'] !== s.csrf) {
          res.writeHead(419, { 'Content-Type': 'application/json' });
          return res.end('{"message":"CSRF token mismatch."}');
        }
        if (f.get('captcha_code') !== s.captcha) {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message: 'The given data was invalid.', errors: { captcha_code: ['El captcha es incorrecto.'] } }));
        }
        s.captcha = null;
        const multas = multasPorPlaca[f.get('placa')] || [];
        // Mismo formato que el portal real (ver muestras/): secciones del wizard y contadores en <script>
        const tabla = multas.length
          ? `<table><thead><tr><th>Folio</th><th>Fecha de infracción</th><th>Motivo</th><th>Fundamento</th><th>Sanción</th><th>Importe</th><th>Situación</th></tr></thead><tbody>${multas.map((m) => `<tr>${m.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
          : '';
        const html = `<div>CONSULTA DE ADEUDOS DE TENENCIA <p>No existen adeudos</p></div>
          <div>CONSULTA Y PAGO DE INFRACCIONES AL REGLAMENTO DE TRÁNSITO DE LA CDMX
            <script>var $infracciones_no_pagadas = "${multas.length}"; var $total_infracciones = "${multas.length}";</script>${tabla}</div>
          <div>CONSULTA Y PAGO DE SANCIONES AMBIENTALES
            <script>var $sanciones_no_pagadas = "0"; var $total_sanciones = "0";</script></div>
          <div>Tu puntaje actual es 10</div>`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'valido', html, tenencia_code: 'sin_adeudos', fotocivicas_verifica: true, sin_derecho: false }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return server;
}
