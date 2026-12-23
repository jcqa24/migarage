# Pruebas con Postman

| Colección | Qué prueba |
|---|---|
| `migarage-flota` | El flujo actual: registrar placas, leerlas de la base, subir la boleta de verificación y seguridad |
| `migarage-cache-diario` | Diagnóstico de las consultas en vivo, que hoy están cerradas para la app |

## Flota

Necesita MySQL con las migraciones (`npm run db:up`), la placa simulada (`BD/Juan/prueba_placa_simulada.sql`) y una clave en `ADMIN_API_KEYS`. No consulta páginas externas y borra las placas que registra. Con `AUTH_DESACTIVADA=true` deja `jwt_secret` vacío: las pruebas de tokens de la carpeta 4 se omiten.

1. `npm start`
2. **Import** → `postman/migarage-flota.postman_collection.json`.
3. En **Variables**, llena en *Current value* `jwt_secret` (tu `JWT_SECRET`) y `admin_key` (una de `ADMIN_API_KEYS`).
4. Clic derecho en la colección → **Run**, en orden.

```bash
postman collection run postman/migarage-flota.postman_collection.json --env-var jwt_secret=<JWT_SECRET> --env-var admin_key=<clave>
```

# Una consulta externa por día (`migarage-cache-diario`)

Comprueba que el portal de multas CDMX y el proveedor REPUVE se consultan una sola vez al día por vehículo.

| Carpeta | Cómo se corre | Qué comprueba |
|---|---|---|
| 1 · REPUVE | automática, con un proveedor **falso** | 3 peticiones de 2 usuarios → 1 sola llamada al proveedor |
| 2 · Multas CDMX | a mano: **portal SAF real**, tú tecleas el CAPTCHA | la 2.ª persona recibe el resultado sin CAPTCHA, aunque mande `forzar` |
| 3 · Circulación | automática | Hoy No Circula se calcula en cada petición (sin caché) |

El cambio de día (medianoche de CDMX) no se puede probar desde Postman sin esperar; lo cubren `test/multas/cache-diario.test.js` y `test/repuve/dominio.test.js`.

## 1. Arrancar (dos terminales, desde `migarage-api/`)

```bash
node postman/proveedor-repuve-falso.js
```

```bash
# PowerShell
$env:REPUVE_API_URL="http://localhost:3999/consultar"; $env:REPUVE_API_KEY="clave-falsa"; $env:CONSULTAS_EN_VIVO="true"; npm run demo
```

`CONSULTAS_EN_VIVO=true` abre las rutas en vivo; sin ella responden 409. `npm run demo` usa memoria (sin MySQL) y el `JWT_SECRET` de tu `.env`. Para probar contra MySQL usa `npm start` con las mismas variables; ahí el resultado del día sobrevive a reiniciar la API.

## 2. Importar en Postman

1. **Import** → `postman/migarage-cache-diario.postman_collection.json`.
2. En la colección, pestaña **Variables**:
   - `jwt_secret`: el valor de `JWT_SECRET` de tu `.env` (ponlo en *Current value* para que no se sincronice con la nube de Postman). La colección firma sola los tokens de dos usuarios, `postman-a` y `postman-b`.
   - `base_url`: `http://localhost:3006` (el `PORT` de tu `.env`).
   - `placa_multas`: una placa CDMX real para la carpeta 2.

## 3. Correr

- **Carpeta 1 y 3:** clic derecho → **Run folder**. Todo debe salir en verde.
- **Carpeta 2, una petición a la vez:**
  1. Envía *1. Usuario A inicia la consulta*. Abre la pestaña **Visualize** de la respuesta para ver el CAPTCHA. (Si responde 200 con `desde_cache: true`, esa placa ya se consultó hoy.)
  2. Escribe el texto en la variable `captcha` y envía *2. Enviar CAPTCHA*. Si responde 422, hay un CAPTCHA nuevo en Visualize: corrige `captcha` y repite.
  3. Envía *3. Usuario B…*: debe responder 200 con `desde_cache: true`, sin CAPTCHA.

Si repites la carpeta 1 con la API ya encendida, cambia `placa_repuve` (y `placa_repuve_variante`) o reinicia la API: la placa anterior ya tiene resultado de hoy y la primera petición también saldría desde caché.

## Desde la terminal (Postman CLI)

```bash
postman collection run postman/migarage-cache-diario.postman_collection.json \
  -i "1 · REPUVE (automático, proveedor falso)" -i "3 · Circulación (sin caché)" \
  --env-var jwt_secret=<tu JWT_SECRET>
```
