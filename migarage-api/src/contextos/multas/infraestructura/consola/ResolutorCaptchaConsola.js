// Adaptador de consola del puerto ResolutorCaptcha. Cuando una consulta pide CAPTCHA, guarda la imagen
// en un archivo temporal, la abre con el visor del sistema y pide el texto en la terminal del servidor.
// La petición HTTP espera la respuesta y regresa directo el JSON con las multas.
// Se activa con MULTAS_CAPTCHA_CONSOLA=true; requiere a una persona frente a la terminal.
import readline from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const EXTENSIONES = /** @type {Record<string, string>} */ ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' });
// Tiempo que se reserva para enviar el texto al portal antes de que la sesión expire.
const MARGEN_MS = 5_000;

/** @param {string} archivo */
function abrirImagen(archivo) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [archivo]]
    : process.platform === 'darwin' ? ['open', [archivo]]
      : ['xdg-open', [archivo]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch {
    // Sin visor disponible: queda la ruta impresa en la consola.
  }
}

/**
 * @param {object} [o]
 * @param {NodeJS.ReadableStream} [o.entrada]
 * @param {NodeJS.WritableStream} [o.salida]
 * @param {string} [o.carpeta]  dónde se guardan las imágenes mientras se espera el texto
 * @param {boolean} [o.abrir]   abrir la imagen con el visor del sistema
 * @returns {import('../../aplicacion/puertos.js').ResolutorCaptcha}
 */
export function crearResolutorCaptchaConsola({
  entrada = process.stdin,
  salida = process.stdout,
  carpeta = path.join(os.tmpdir(), 'migarage-captcha'),
  abrir = true,
} = {}) {
  /** @type {readline.Interface | null} */
  let rl = null;
  const interfaz = () => {
    if (!rl) {
      rl = readline.createInterface({ input: entrada, output: salida, terminal: false });
      rl.on('close', () => { rl = null; });
    }
    return rl;
  };

  /**
   * @param {Parameters<import('../../aplicacion/puertos.js').ResolutorCaptcha['pedirTexto']>[0]} d
   * @param {number} limite  hora (ms) a partir de la cual ya no sirve contestar
   */
  async function preguntar(d, limite) {
    if (limite - Date.now() <= 0) return null; // expiró mientras esperaba su turno
    const archivo = path.join(carpeta, `${d.consultaId}.${EXTENSIONES[d.captcha.mime] ?? 'png'}`);
    try {
      await mkdir(carpeta, { recursive: true });
      await writeFile(archivo, Buffer.from(d.captcha.base64, 'base64'));
      if (abrir) abrirImagen(archivo);
      salida.write(
        `\n[CAPTCHA] Multas ${d.entidad} · placa ${d.placa} · consulta ${d.consultaId}\n`
        + (d.error ? `  ${d.error.mensaje} Esta es una imagen nueva.\n` : '')
        + `  Imagen: ${archivo}\n`,
      );
      const segundos = Math.ceil((limite - Date.now()) / 1000);
      const texto = await interfaz().question(`  Texto (${segundos} s; vacío = dejar que el cliente lo resuelva): `, {
        signal: AbortSignal.timeout(Math.max(limite - Date.now(), 1)),
      });
      return texto.trim() || null;
    } catch (e) {
      const motivo = e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError') ? 'Sin respuesta a tiempo' : `No se pudo preguntar (${e instanceof Error ? e.message : e})`;
      salida.write(`\n  ${motivo}; la API devuelve el CAPTCHA al cliente.\n`);
      return null;
    } finally {
      await rm(archivo, { force: true }).catch(() => {});
    }
  }

  // Una pregunta a la vez: si llegan varias consultas juntas, esperan su turno en orden.
  /** @type {Promise<unknown>} */
  let cola = Promise.resolve();

  return {
    pedirTexto(d) {
      const limite = Date.now() + d.expiraEnSegundos * 1000 - MARGEN_MS;
      const turno = cola.then(() => preguntar(d, limite));
      cola = turno.catch(() => null);
      return turno;
    },
  };
}
