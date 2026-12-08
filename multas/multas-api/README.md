# API de multas por placa (GRUPO GEVHE) — CDMX v0.1

Consulta las infracciones de una placa directo en el portal oficial de la SAF CDMX
(`https://data.finanzas.cdmx.gob.mx/consulta_adeudos`). No usa APIs de terceros ni dependencias npm (Node ≥ 20).

## Cómo funciona el portal
- Es Laravel: cookie `laravel_session` + token CSRF (`_token` / `meta csrf-token`).
- Pide **placa** y un **CAPTCHA de imagen** (`/captcha/flat`).
- La API abre la sesión, lee el formulario de forma dinámica (no depende de nombres de campo fijos),
  descarga el CAPTCHA y, con la misma sesión, envía la consulta y convierte la tabla HTML a JSON.

## Uso
```bash
API_KEYS=clave1,clave2 PORT=3005 npm start
npm test   # pruebas contra un portal simulado
```

### 1) Iniciar consulta
```http
POST /v1/multas/consultas
X-API-Key: clave1
{ "placa": "ABC-1234", "estado": "cdmx" }
```
Respuesta `202`:
```json
{ "estatus": "requiere_captcha", "consulta_id": "uuid", "captcha": { "mime": "image/png", "base64": "...", "data_uri": "data:image/png;base64,..." }, "expira_en_segundos": 240 }
```
Si la placa se consultó en los últimos 30 min, regresa `200` directo desde caché (`"forzar": true` para saltarla).

### 2) Enviar CAPTCHA
```http
POST /v1/multas/consultas/{consulta_id}/captcha
{ "captcha": "K7P2Q" }
```
Respuesta `200`:
```json
{
  "estatus": "completada", "estado": "cdmx", "placa": "ABC1234",
  "total_multas": 2, "monto_total": 3394.2,
  "multas": [
    { "folio": "03123456", "fecha": "12/09/2026", "motivo": "Estacionarse en lugar prohibido",
      "fundamento": "Art. 30 Fr. I RTCDMX", "sancion": "20 UMA", "monto": "$2,262.80", "monto_numero": 2262.8, "estatus": "NO PAGADA" }
  ]
}
```
CAPTCHA incorrecto → `422` con un CAPTCHA nuevo para el mismo `consulta_id` (hasta 3 reintentos).

### Errores
`PLACA_INVALIDA` 400 · `NO_AUTORIZADO` 401 · `CONSULTA_NO_ENCONTRADA` 404 · `CAPTCHA_INCORRECTO` / `SESION_EXPIRADA` 422 ·
`DEMASIADAS_PETICIONES` 429 · `PORTAL_NO_DISPONIBLE` / `RESPUESTA_NO_RECONOCIDA` 502 · `TIEMPO_AGOTADO` 504

## Pendiente antes de producción
1. **Calibrar con una respuesta real.** Arranquen con `DEBUG_HTML_DIR=./muestras npm start` para guardar cada respuesta cruda del portal. El parser se probó contra un portal simulado. Guarden el HTML de una consulta
   real con multas y otra sin multas y ajusten `MAPA` e `interpretar()` en `src/fuentes/cdmx.js`.
   Si llega `RESPUESTA_NO_RECONOCIDA`, el log trae una muestra del texto.
2. **Redis** en vez de `TtlStore` si corren varias instancias (las cookies de sesión deben ir con el `consulta_id`).
3. **Monitoreo**: alerta si sube la tasa de `RESPUESTA_NO_RECONOCIDA` (indica que cambió el portal).

## Siguientes fuentes
Agregar un módulo en `src/fuentes/` con `iniciar()` y `consultar()` y registrarlo en `crearApp({ fuentes })`:
Edomex (`infracciones.ssedomex.gob.mx`), Morelos, Guerrero. Fotocívicas CDMX requieren Llave CDMX del dueño, así que
no entran en este flujo por placa.
