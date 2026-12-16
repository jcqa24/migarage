// Adaptador del puerto FuenteContingencia: lee el estado de contingencia desde una página pública (CAMe / SEDEMA).
// IMPORTANTE: el parser trabaja sobre el texto de la página y es heurístico. Valídalo con la
// página real que configures en CONTINGENCIA_URL; si cambia su redacción hay que ajustarlo.
// Lo registrado manualmente siempre tiene prioridad sobre lo automático.

const quitarAcentos = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function htmlATexto(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Interpreta el texto de un comunicado.
 * @returns {{ estado: 'activa'|'suspendida'|'desconocido', fase?: '1'|'2', paridad?: 'par'|'impar' }}
 */
export function interpretarComunicado(texto) {
  const t = quitarAcentos(htmlATexto(texto)).toLowerCase();

  if (/(se suspende|suspension de la|se levanta|concluye|sin contingencia)[^.]{0,80}(contingencia|fase)/.test(t)) {
    return { estado: 'suspendida' };
  }
  const activa = /(se activa|se mantiene|continua|permanece|activacion)[^.]{0,80}(contingencia|fase)/.test(t);
  const fase = /fase\s*(ii|2)\b/.test(t) ? '2' : /fase\s*(i|1)\b/.test(t) ? '1' : null;
  if (!activa || !fase) return { estado: 'desconocido' };

  const par = /terminacion(?:es)?[^.]{0,40}\b(par|pares|non|nones|impar|impares)\b/.exec(t);
  const paridad = par ? (par[1].startsWith('par') ? 'par' : 'impar') : undefined;
  return { estado: 'activa', fase, paridad };
}

export function crearFuenteContingencia({ url = process.env.CONTINGENCIA_URL, fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
  if (!url) return null;
  return {
    url,
    async leer() {
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'migarage-api' } });
      if (!r.ok) throw new Error(`La fuente de contingencias respondió ${r.status}`);
      return interpretarComunicado(await r.text());
    },
  };
}
