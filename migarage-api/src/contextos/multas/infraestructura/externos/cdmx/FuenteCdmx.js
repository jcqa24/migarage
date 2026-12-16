// Adaptador del puerto FuenteInteractiva: Secretaría de Administración y Finanzas CDMX - Consulta de adeudos (infracciones)
// https://data.finanzas.cdmx.gob.mx/consulta_adeudos
//
// El portal es Laravel: requiere cookie de sesión + _token CSRF + CAPTCHA de imagen
// (ruta /captcha/flat, paquete mews/captcha). El flujo se divide en 2 pasos:
//   1) iniciar(): abre sesión, lee el formulario y descarga el CAPTCHA.
//   2) consultar(): envía placa + texto del CAPTCHA con la MISMA sesión y parsea la tabla.

import { ErrorDominio } from '../../../../../compartido/dominio/ErrorDominio.js';
import { CookieJar } from './cookies.js';
import { forms, metaCsrf, tablas, texto } from './html.js';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export function crearFuenteCdmx({ baseUrl = 'https://data.finanzas.cdmx.gob.mx', ruta = '/consulta_adeudos', rutaAjax = '/consulta_adeudos/obtenAdeudos', timeoutMs = 20000 } = {}) {
  const urlConsulta = new URL(ruta, baseUrl).toString();

  async function pedir(jar, url, opts = {}) {
    let r;
    try {
      r = await fetch(url, {
        ...opts,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': UA, 'Accept-Language': 'es-MX,es;q=0.9', Cookie: jar.header(), ...(opts.headers || {}) },
      });
    } catch (e) {
      if (e?.name === 'TimeoutError') throw new ErrorDominio('TIEMPO_AGOTADO', 'El portal oficial no respondió a tiempo.');
      throw fallo('PORTAL_NO_DISPONIBLE', 'No fue posible conectar con el portal oficial.', { causa: e?.message });
    }
    jar.absorb(r);
    // Seguimos redirecciones a mano para no perder cookies (Laravel redirige tras POST con errores)
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      return pedir(jar, new URL(r.headers.get('location'), url).toString(), { headers: { Referer: url } });
    }
    return r;
  }

  function localizarFormulario(html) {
    const fs = forms(html);
    const f = fs.find((x) => x.inputs.some((i) => /placa/i.test(i.name))) || fs.find((x) => x.inputs.some((i) => /captcha/i.test(i.name)));
    if (!f) throw fallo('FORMULARIO_NO_ENCONTRADO', 'No se encontró el formulario de placa; el portal pudo haber cambiado.');
    const campoPlaca = f.inputs.find((i) => /placa/i.test(i.name))?.name;
    const campoCaptcha = f.inputs.find((i) => /captcha/i.test(i.name))?.name;
    const captchaSrc = f.imgs.find((s) => /captcha/i.test(s)) || html.match(/<img[^>]+src=["']([^"']*captcha[^"']*)["']/i)?.[1];
    return { ...f, campoPlaca, campoCaptcha, captchaSrc };
  }

  return {
    tipo: /** @type {const} */ ('interactiva'),
    nombre: 'SAF CDMX - Consulta de adeudos',

    async iniciar() {
      const jar = new CookieJar();
      const r = await pedir(jar, urlConsulta);
      if (!r.ok) throw fallo('PORTAL_NO_DISPONIBLE', `El portal respondió HTTP ${r.status}`);
      const html = await r.text();
      const form = localizarFormulario(html);
      const csrf = metaCsrf(html) || form.inputs.find((i) => i.name === '_token')?.value;

      let captcha = null;
      if (form.captchaSrc) {
        const ri = await pedir(jar, new URL(form.captchaSrc, urlConsulta).toString(), { headers: { Referer: urlConsulta, Accept: 'image/*' } });
        const buf = Buffer.from(await ri.arrayBuffer());
        captcha = { mime: ri.headers.get('content-type') || 'image/png', base64: buf.toString('base64') };
      }

      return {
        sesion: { jar, csrf, form, urlConsulta },
        captcha, // null si el portal dejó de pedir CAPTCHA
      };
    },

    // El formulario NO se envía de forma normal: consulta_adeudos.js hace un AJAX
    // POST {base}/consulta_adeudos/obtenAdeudos (placa, captcha_code) con header X-CSRF-TOKEN
    // y recibe JSON: { status: 'valido', html: '...', tenencia_code, fotocivicas_verifica, sin_derecho }
    async consultar(sesion, placa, textoCaptcha) {
      const { jar, csrf, urlConsulta: ref } = sesion;
      const datos = new URLSearchParams({ placa, captcha_code: textoCaptcha ?? '' });
      const r = await pedir(jar, new URL(rutaAjax, ref).toString(), {
        method: 'POST',
        body: datos.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-TOKEN': csrf || '',
          Referer: ref,
          Origin: new URL(ref).origin,
        },
      });
      const cuerpo = await r.text();
      await guardarMuestra(cuerpo, placa, r.status);
      if (r.status === 419) throw fallo('SESION_EXPIRADA', 'La sesión del portal expiró (419). Inicia una nueva consulta.');

      let json;
      try {
        json = JSON.parse(cuerpo);
      } catch {
        throw fallo(r.ok ? 'RESPUESTA_NO_RECONOCIDA' : 'PORTAL_NO_DISPONIBLE', `El portal respondió HTTP ${r.status} sin JSON.`, { muestra: texto(cuerpo).slice(0, 300) });
      }

      // Errores de validación de Laravel (422): { message, errors: { captcha_code: [...], placa: [...] } }
      if (json.errors) {
        const msgs = Object.entries(json.errors).flatMap(([campo, v]) => [].concat(v).map((m) => ({ campo, m })));
        if (msgs.some((x) => /captcha/i.test(x.campo) || /captcha/i.test(x.m))) throw fallo('CAPTCHA_INCORRECTO', 'El texto del CAPTCHA no coincide.');
        throw fallo('PLACA_RECHAZADA', msgs.map((x) => x.m).join(' ') || 'El portal rechazó la consulta.');
      }
      if (!r.ok) throw fallo('PORTAL_NO_DISPONIBLE', `El portal respondió HTTP ${r.status}`);
      if (json.status !== 'valido') {
        throw fallo('RESPUESTA_NO_RECONOCIDA', json.msg || `Estatus del portal: ${json.status ?? 'vacío'}`, { muestra: cuerpo.slice(0, 300) });
      }

      const { multas, total_multas, monto_total, placa: _placa, ...extras } = interpretar(json.html || '', placa);
      return {
        multas: multas.map(aDatosMulta),
        totalMultas: total_multas,
        montoTotal: monto_total,
        adicionales: {
          ...extras,
          tenencia: extras.tenencia_detalle.estado, // sin_adeudos | no_localizada | con_adeudos | desconocido
          tenencia_codigo_portal: json.tenencia_code ?? null, // p. ej. 'sin_adeudos', 'consulta_pagos_class_010'
          fotocivicas_verifica: json.fotocivicas_verifica ?? null,
          sin_derecho: json.sin_derecho ?? null,
        },
      };
    },
  };
}

// Para calibrar el parser: con DEBUG_HTML_DIR=./muestras se guarda cada respuesta cruda del portal
async function guardarMuestra(cuerpo, placa, status) {
  const dir = process.env.DEBUG_HTML_DIR;
  if (!dir) return;
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  await mkdir(dir, { recursive: true });
  const ext = /^\s*[{[]/.test(cuerpo) ? 'json' : 'html';
  await writeFile(join(dir, `${placa}-${status}-${Date.now()}.${ext}`), cuerpo);
}

// ---------- Interpretación del HTML de resultados ----------

const MAPA = [
  ['folio', /folio|boleta|n[uú]m(ero)?\.? de infracci/i],
  ['fecha', /fecha/i],
  ['motivo', /motivo|infracci[oó]n|descripci|concepto/i],
  ['fundamento', /fundamento|art[ií]culo|reglamento/i],
  ['sancion', /sanci[oó]n|d[ií]as|umas?|salarios/i],
  ['monto', /monto|importe|total|adeudo|\$/i],
  ['estatus', /estatus|estado|situaci[oó]n|pagad/i],
  ['autoridad', /autoridad|dependencia|origen/i],
];

function normalizarFila(headers, fila) {
  const out = {};
  headers.forEach((h, i) => {
    const campo = MAPA.find(([, re]) => re.test(h))?.[0];
    const valor = fila[i] ?? '';
    if (campo && out[campo] === undefined) out[campo] = valor;
    else out[`col_${slug(h) || i}`] = valor;
  });
  if (out.monto !== undefined) out.monto_numero = numero(out.monto);
  return out;
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const numero = (s) => {
  const n = parseFloat(String(s).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
};

// El campo `html` del JSON trae varias secciones (wizard): tenencia, infracciones SSC,
// sanciones SEDEMA, fotocívicas y vigencia de tarjeta. Los contadores vienen en <script>:
//   var $infracciones_no_pagadas = "0"; var $total_infracciones = "0"; (igual para sanciones)
const SEC_TENENCIA = /CONSULTA DE ADEUDOS DE TENENCIA/i;
const SEC_INFRACCIONES = /CONSULTA Y PAGO DE INFRACCIONES/i;
const SEC_SANCIONES = /CONSULTA Y PAGO DE SANCIONES/i;
const SEC_FOTOCIVICAS = /Detalle de fotoc[ií]vicas|Tu puntaje actual/i;

function cortar(html, inicio, fin) {
  const a = html.search(inicio);
  if (a < 0) return '';
  const resto = html.slice(a);
  const b = fin ? resto.slice(1).search(fin) : -1;
  return b < 0 ? resto : resto.slice(0, b + 1);
}

function varJs(html, nombre) {
  const m = html.match(new RegExp(`var\\s+\\$${nombre}\\s*=\\s*["']?(\\d+)`));
  return m ? Number(m[1]) : null;
}

function detalle(seccion) {
  return tablas(seccion)
    .filter((t) => t.headers.some((h) => MAPA.some(([, re]) => re.test(h))) && t.rows.length)
    .flatMap((t) => t.rows.filter((f) => f.length === t.headers.length && !/^total/i.test(f[0] || '')).map((f) => normalizarFila(t.headers, f)));
}

export function interpretar(html, placa) {
  const infrNoPag = varJs(html, 'infracciones_no_pagadas');
  const infrTotal = varJs(html, 'total_infracciones');
  const sancNoPag = varJs(html, 'sanciones_no_pagadas');
  const sancTotal = varJs(html, 'total_sanciones');

  if (infrNoPag === null && sancNoPag === null && !SEC_INFRACCIONES.test(html)) {
    throw fallo('RESPUESTA_NO_RECONOCIDA', 'No se encontraron las secciones de infracciones en la respuesta.', { muestra: texto(html).slice(0, 500) });
  }

  const secInfr = cortar(html, SEC_INFRACCIONES, SEC_SANCIONES);
  const secSanc = cortar(html, SEC_SANCIONES, SEC_FOTOCIVICAS);
  const multas = detalle(secInfr);
  const sanciones = detalle(secSanc);

  const tTen = texto(cortar(html, SEC_TENENCIA, SEC_INFRACCIONES));
  const plano = texto(html);
  const tarjeta = plano.match(/Tarjeta de circulaci[oó]n Estatus:\s*(\S+)\s*Fecha de vigencia:\s*(\d{4}-\d{2}-\d{2})/i);
  const puntos = plano.match(/Tu puntaje actual es\s*(\d+)/i);

  const pendientesInfr = infrNoPag ?? multas.filter((m) => !/pagad/i.test(m.estatus || '') || /no pagad/i.test(m.estatus || '')).length;
  const monto_total = Math.round(multas.reduce((s, m) => s + (m.monto_numero || 0), 0) * 100) / 100;

  return {
    placa,
    total_multas: pendientesInfr, // infracciones de tránsito NO pagadas
    monto_total, // suma del detalle (0 si el portal no publica montos)
    multas,
    infracciones: {
      no_pagadas: infrNoPag,
      total: infrTotal,
      // si hay pendientes pero no pudimos leer la lista, hay que calibrar con una muestra real
      detalle_completo: !(infrNoPag > 0 && multas.length === 0),
    },
    sanciones_ambientales: { no_pagadas: sancNoPag, total: sancTotal, detalle: sanciones, detalle_completo: !(sancNoPag > 0 && sanciones.length === 0) },
    tenencia_detalle: {
      // sin_adeudos | no_localizada | con_adeudos | desconocido
      estado: /No existen adeudos/i.test(tTen) ? 'sin_adeudos'
        : /no se localiz/i.test(tTen) ? 'no_localizada'
        : /\$\s*[\d,]+|adeudo/i.test(tTen.replace(/CONSULTA DE ADEUDOS DE TENENCIA/i, '')) ? 'con_adeudos'
        : 'desconocido',
      mensaje: tTen.replace(/CONSULTA DE ADEUDOS DE TENENCIA/i, '').trim().slice(0, 200) || null,
      placa_anterior: tTen.match(/Placa anterior:\s*([A-Z0-9]+)/i)?.[1] ?? null,
    },
    fotocivicas_puntos: puntos ? Number(puntos[1]) : null,
    tarjeta_circulacion: tarjeta
      ? { estatus: tarjeta[1], vigencia: tarjeta[2] }
      : /Tarjeta de circulaci[oó]n Placa no localizada/i.test(plano) ? { estatus: 'No localizada', vigencia: null } : null,
  };
}

// Error de la fuente: el detalle técnico (muestra del HTML) va a la bitácora, nunca a la respuesta.
function fallo(codigo, mensaje, extra = undefined) {
  if (extra && /^(PORTAL_NO_DISPONIBLE|RESPUESTA_NO_RECONOCIDA|FORMULARIO_NO_ENCONTRADO)$/.test(codigo)) console.error(`[multas:cdmx] ${codigo}: ${mensaje}`, extra);
  return new ErrorDominio(codigo, mensaje);
}

// Fila normalizada del portal -> DatosMulta del dominio. Lo que no es común queda en "adicionales".
function aDatosMulta({ folio, fecha, motivo, monto, monto_numero, estatus, autoridad, ...resto }) {
  return {
    folio: folio ?? null, fecha: fecha ?? null, motivo: motivo ?? null,
    montoTexto: monto ?? null, montoNumero: monto_numero ?? null,
    estatus: estatus ?? null, autoridad: autoridad ?? null,
    adicionales: resto,
  };
}
