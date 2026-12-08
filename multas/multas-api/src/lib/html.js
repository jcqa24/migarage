// Utilidades de parseo HTML sin dependencias. Suficiente para el portal de Finanzas
// (HTML server-rendered de Laravel/Blade). Si el portal cambia mucho, cambiar a cheerio.

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ' };

export function decode(str = '') {
  return str
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m);
}

export function texto(html = '') {
  return decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function attrs(tag) {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  const cuerpo = tag.replace(/^<\s*[a-zA-Z0-9]+/, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(cuerpo))) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

export function metaCsrf(html) {
  const m = html.match(/<meta[^>]+name=["']csrf-token["'][^>]*>/i);
  return m ? attrs(m[0]).content : undefined;
}

// Devuelve los <form> con su action, method e inputs (incluyendo hidden)
export function forms(html) {
  const res = [];
  const re = /<form\b[^>]*>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = re.exec(html))) {
    const apertura = m[0].match(/<form\b[^>]*>/i)[0];
    const a = attrs(apertura);
    const inputs = [];
    const reIn = /<(input|select|textarea)\b[^>]*>/gi;
    let mi;
    while ((mi = reIn.exec(m[1]))) {
      const ia = attrs(mi[0]);
      if (ia.name) inputs.push({ tag: mi[1].toLowerCase(), name: ia.name, type: (ia.type || '').toLowerCase(), value: ia.value ?? '' });
    }
    const imgs = [...m[1].matchAll(/<img\b[^>]*>/gi)].map((x) => attrs(x[0]).src).filter(Boolean);
    res.push({ action: a.action || '', method: (a.method || 'GET').toUpperCase(), inputs, imgs, html: m[0] });
  }
  return res;
}

// Extrae todas las <table> como { headers: [], rows: [[]] }
export function tablas(html) {
  const out = [];
  for (const t of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const filas = [...t[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((tr) =>
      [...tr[0].matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => ({ th: c[1].toLowerCase() === 'th', v: texto(c[2]) }))
    ).filter((f) => f.length);
    if (!filas.length) continue;
    let headers = [];
    let rows = filas;
    if (filas[0].every((c) => c.th) || filas.length > 1) {
      headers = filas[0].map((c) => c.v);
      rows = filas.slice(1);
    }
    out.push({ headers, rows: rows.map((f) => f.map((c) => c.v)) });
  }
  return out;
}
