// Adaptador del puerto EnviadorPush: Firebase Cloud Messaging (API HTTP v1), que usa sigevApp.
import { readFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';

const URL_OAUTH = 'https://oauth2.googleapis.com/token';
const ALCANCE = 'https://www.googleapis.com/auth/firebase.messaging';
/** Canal que crea sigevApp (lib/firebase_init.dart): sin él Android muestra el aviso sin sonido. */
const CANAL_ANDROID = 'high_importance_channel_sigevapp';
const ESPERA_MS = 10_000;

/**
 * @param {object} p
 * @param {{ project_id: string, client_email: string, private_key: string }} p.cuenta  cuenta de servicio de Firebase
 * @param {typeof fetch} [p.pedir]
 * @param {() => number} [p.ahoraMs]
 * @returns {import('../../aplicacion/puertos.js').EnviadorPush}
 */
export function crearEnviadorFcm({ cuenta, pedir = fetch, ahoraMs = () => Date.now() }) {
  const url = `https://fcm.googleapis.com/v1/projects/${cuenta.project_id}/messages:send`;
  /** @type {{ token: string, vence: number } | null} */
  let acceso = null;

  async function tokenDeAcceso() {
    if (acceso && ahoraMs() < acceso.vence) return acceso.token;
    const assertion = jwt.sign({ scope: ALCANCE }, cuenta.private_key, {
      algorithm: 'RS256', issuer: cuenta.client_email, audience: URL_OAUTH, expiresIn: '1h',
    });
    const r = await pedir(URL_OAUTH, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (!r.ok) throw new Error(`Google rechazó la cuenta de servicio de Firebase (HTTP ${r.status}).`);
    const d = await r.json();
    acceso = { token: d.access_token, vence: ahoraMs() + (d.expires_in - 300) * 1000 };
    return acceso.token;
  }

  const publicar = async (/** @type {object} */ message) => pedir(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokenDeAcceso()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    signal: AbortSignal.timeout(ESPERA_MS),
  });

  return {
    async preparar() { await tokenDeAcceso(); },
    async enviar(token, { titulo, cuerpo }, datos) {
      const mensaje = {
        token,
        notification: { title: titulo, body: cuerpo },
        data: datos,
        android: { priority: 'high', notification: { channel_id: CANAL_ANDROID, sound: 'default' } },
        apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
      };
      let r = await publicar(mensaje);
      if (r.status === 401) { // acceso revocado antes de vencer: se pide otro una vez
        acceso = null;
        r = await publicar(mensaje);
      }
      if (r.ok) return 'enviado';
      const e = (await r.json().catch(() => ({}))).error ?? {};
      const codigo = e.details?.find((/** @type {any} */ d) => d.errorCode)?.errorCode ?? e.status;
      if (codigo === 'UNREGISTERED') return 'telefono_inexistente'; // desinstaló la app; la tabla es de SIGEV, no se borra aquí
      throw new Error(`FCM respondió HTTP ${r.status} ${codigo ?? ''}`.trim());
    },
  };
}

/**
 * Enviador según el entorno. null = apagado, que es lo normal fuera de producción: la base de pruebas tiene teléfonos reales.
 * @param {Record<string, string | undefined>} [env]
 */
export function enviadorDesdeEntorno(env = process.env) {
  if (env.PUSH_NOTIFICACIONES_ACTIVAS !== 'true') return null;
  if (!env.FIREBASE_CREDENTIALS) throw new Error('[notificaciones] PUSH_NOTIFICACIONES_ACTIVAS=true requiere FIREBASE_CREDENTIALS (ruta al JSON de la cuenta de servicio).');
  /** @type {any} */
  let cuenta;
  try {
    cuenta = JSON.parse(readFileSync(env.FIREBASE_CREDENTIALS, 'utf8'));
  } catch {
    throw new Error('[notificaciones] No se pudo leer el archivo de FIREBASE_CREDENTIALS.');
  }
  if (!cuenta.project_id || !cuenta.client_email || !cuenta.private_key) throw new Error('[notificaciones] FIREBASE_CREDENTIALS no es una cuenta de servicio de Firebase.');
  return crearEnviadorFcm({ cuenta });
}
