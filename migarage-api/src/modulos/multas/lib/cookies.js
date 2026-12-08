// Cookie jar mínimo (por sesión) para mantener laravel_session / XSRF-TOKEN del portal.
export class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  // Lee todos los Set-Cookie de una respuesta de fetch
  absorb(response) {
    const lista = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
    for (const raw of lista) {
      const [par] = raw.split(';');
      const i = par.indexOf('=');
      if (i <= 0) continue;
      const nombre = par.slice(0, i).trim();
      const valor = par.slice(i + 1).trim();
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(raw)) this.cookies.delete(nombre);
      else this.cookies.set(nombre, valor);
    }
  }

  get(nombre) {
    return this.cookies.get(nombre);
  }

  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}
