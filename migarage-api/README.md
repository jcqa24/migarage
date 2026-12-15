# migarage-api

API de la app Migarage. Un solo servicio con dos módulos:

- **circula**: dice si un vehículo circula en CDMX (Hoy No Circula, contingencias Fase I/II, horario 05:00–22:00, zona `America/Mexico_City`).
- **multas**: consulta infracciones por placa en el portal oficial de la SAF CDMX (con CAPTCHA que teclea el usuario).
- **consulta general**: agrega circulación, días restringidos, multas y calendario de verificación 2027 en una sola respuesta.
- **verificación**: sirve el catálogo de estados y el calendario 2027 desde el mismo servidor.

Stack: Node ≥ 22, Express 5, MySQL 8 / MariaDB (`mysql2`). El diseño completo está en [docs/DISENO.md](docs/DISENO.md).

## Instalación (VPS, una instancia)

```bash
npm ci --omit=dev
cp .env.example .env        # DB_*, JWT_SECRET o JWT_PUBLIC_KEY, ADMIN_API_KEYS
npm run db:up               # aplica las migraciones de BD/Juan (*_up.sql)
pm2 start npm --name migarage-api -- start   # puerto 3006 por defecto
```

Va detrás de nginx con HTTPS. Usa `proxy_read_timeout 60s`, porque el portal de multas puede tardar hasta 20 s. Con `NODE_ENV=production` el servicio no arranca si falta la clave JWT, y no sirve la página de prueba.

## Autenticación

| Rutas | Mecanismo |
|---|---|
| `/v1/circula/...`, `/v1/multas/...` | `Authorization: Bearer <JWT del backend de la app>` (HS256 con `JWT_SECRET` o RS256/ES256 con `JWT_PUBLIC_KEY`) |
| `/v1/consulta-general/...` | El mismo JWT; se reenvía a circulación/multas y se valida aquí antes de consultar calendario. |
| `/v1/admin/...` | `X-Admin-Key: <una de ADMIN_API_KEYS>` |
| `/salud` | pública |

Límites por usuario (`sub` del JWT): 60 peticiones/min en general y 5 consultas nuevas de multas/min. Además, como máximo 3 peticiones simultáneas al portal en todo el servicio.

Errores, siempre con el mismo formato: `{ "error": { "codigo": "...", "mensaje": "..." } }`. Cada respuesta trae el encabezado `X-Request-Id`.

## Circula

### `POST /v1/circula/consultas`

```json
{ "placa": "MAB1235", "holograma": "1", "discapacidad": false, "fecha": "2026-11-30", "hora": "09:00" }
```

`holograma` (`00`, `0`, `1`, `2`, `exento`) y `discapacidad` los manda la app. Si la placa está en la tabla `vehiculos` (corrección manual hecha por un admin), esos datos ganan y la respuesta trae `fuente_holograma: "registro"`. `fecha` y `hora` son opcionales: sin ellas se evalúa el momento actual. Con `fecha` pero sin `hora`, se evalúa el día completo.

```json
{
  "placa": "MAB1235", "holograma": "1", "fuente_holograma": "app",
  "fecha": "2026-11-30", "dia": "lunes", "hora": "09:00", "zona_horaria": "America/Mexico_City",
  "circula": false, "restriccion_en_el_dia": true,
  "horario_restriccion": { "inicio": "05:00", "fin": "22:00" },
  "motivos": [{ "tipo": "hoy_no_circula", "descripcion": "Holograma 1, terminación 5 (engomado amarillo): no circula los lunes." }],
  "contingencia": null, "programa_suspendido": null
}
```

### `POST /v1/circula/dias-no-circula`

```json
{ "placa": "MAB1235", "holograma": "1", "desde": "2026-11-30", "dias": 30 }
```

Devuelve las fechas en que no circula (hasta 90 días), con sus motivos y la regla en texto.

## Multas

### 1) `POST /v1/multas/consultas`

```json
{ "placa": "ABC-1234", "estado": "cdmx", "forzar": false }
```

- `202`: `{ "estatus": "requiere_captcha", "consulta_id": "uuid", "captcha": { "mime", "base64", "data_uri" }, "expira_en_segundos": 240 }`
- `200`: resultado guardado de hace menos de 30 min (`desde_cache: true`). Con `"forzar": true` se ignora la caché.

### 2) `POST /v1/multas/consultas/{consulta_id}/captcha`

```json
{ "captcha": "K7P2Q" }
```

- `200`: `{ "estatus": "completada", "total_multas", "monto_total", "multas": [...], ... }`. El resultado se guarda en MySQL.
- `422 CAPTCHA_INCORRECTO`: trae un CAPTCHA nuevo para el mismo `consulta_id` (hasta 3 reintentos).
- Solo el usuario que inició la consulta puede continuarla. Para cualquier otro, la respuesta es `404`.

### `GET /v1/multas/{placa}?estado=cdmx`

Último resultado guardado, sin pedir CAPTCHA. Si nunca se ha consultado esa placa, responde `404 SIN_CONSULTAS`.

En Flutter: `Image.memory(base64Decode(r['captcha']['base64']))`. Usa un timeout HTTP de unos 30 s en el paso 2.

Errores: `PLACA_INVALIDA` 400 · `ESTADO_NO_SOPORTADO` 400 · `CONSULTA_NO_ENCONTRADA` / `SIN_CONSULTAS` 404 · `CAPTCHA_INCORRECTO` / `SESION_EXPIRADA` / `PLACA_RECHAZADA` 422 · `DEMASIADAS_PETICIONES` 429 · `PORTAL_NO_DISPONIBLE` / `RESPUESTA_NO_RECONOCIDA` 502 · `SERVICIO_OCUPADO` 503 · `TIEMPO_AGOTADO` 504.

## Consulta general

### `GET /v1/consulta-general/estados`

Reenvía el catálogo de estados de la API del calendario para que el frontend no necesite conectarse directamente a otro origen.

### `POST /v1/consulta-general/placa`

Recibe una placa y consulta en paralelo circulación actual, los próximos 30 días restringidos, multas CDMX y el calendario de verificación. Los errores de cada API se devuelven dentro de su sección para permitir resultados parciales.

```json
{
  "placa": "ABC1234",
  "holograma": "1",
  "estado_registro": "CMX",
  "tipo_vehiculo": "private",
  "municipio": ""
}
```

`holograma` es obligatorio (`00`, `0`, `1`, `2` o `exento`). `estado_registro` usa claves de tres letras del calendario (por ejemplo `CMX`, `MEX`); `tipo_vehiculo` acepta `private`, `public_transport` o `cargo`. `municipio` es opcional.

La respuesta tiene `estado_general` (`completo`, `parcial` o `no_disponible`) y `servicios` con `circulacion`, `dias_no_circula`, `multas`, `verificacion` y `tenencia`. Multas puede venir en estado `requiere_captcha`.

### `POST /v1/consulta-general/multas/{consulta_id}/captcha`

Continúa una consulta de multas iniciada por la ruta general:

```json
{ "captcha": "K7P2Q" }
```

La consulta general obtiene la verificación del calendario servido en el mismo proceso. `MIGARAGE_INTERNAL_URL` permite cambiar la URL interna de este servicio (por defecto `http://127.0.0.1:$PORT`, puerto 3006). `CONSULTA_GENERAL_TIMEOUT_MS` ajusta el timeout por cada servicio (25 segundos por defecto). Ya no es necesario iniciar `verification-calendar-api-2027` por separado ni configurar `VERIFICATION_API_URL`.

El módulo combinado expone también `GET /api/v1/states` y `GET /api/v1/verification/calendar?state=CMX&plate=ABC1234&vehicleType=private`. El catálogo de periodos 2027 parte vacío; devuelve `pending` hasta que se agreguen periodos verificados en `src/modulos/verificacion/rutas.js`.

No hay una API independiente de tenencias. El agregador informa el dato solo cuando viene incluido en la respuesta de multas; de otro modo devuelve `tenencia.estado: "sin_fuente"`.

## Administración (`X-Admin-Key`)

| Método y ruta | Body |
|---|---|
| `PUT` / `GET` / `DELETE /v1/admin/vehiculos/:placa` | `{ "holograma": "1", "discapacidad": false }` (corrección manual) |
| `POST /v1/admin/contingencias` | `{ "fecha", "fase": 1, "paridad": "impar", "terminaciones_engomado"?, "restricciones"?, "notas"? }` |
| `GET /v1/admin/contingencias?desde&hasta` · `DELETE /v1/admin/contingencias/:fecha` | |
| `POST /v1/admin/contingencias/sincronizar` | Lee la fuente automática en ese momento |
| `POST` / `GET /v1/admin/suspensiones` · `DELETE /v1/admin/suspensiones/:fecha` | `{ "fecha", "motivo" }` |
| `GET` / `PUT /v1/admin/reglas` | El PUT reemplaza todas las reglas (se valida completo, en una transacción) |

Las reglas viven en las tablas `reglas_*` y se cachean 60 s (`REGLAS_TTL_SEG`). Un `PUT /v1/admin/reglas` se aplica de inmediato.

## Estructura

```
src/
  server.js  app.js
  comun/     auth, errores, placa, límites, ttl-store
  db/        pool compartido y migraciones
  modulos/circula/  rutas, reglas, tiempo, repos, contingencias/
  modulos/multas/   rutas, repos, fuentes/cdmx.js, lib/
BD/Juan/     migraciones AAAA_MM_DD_<nombre>_up.sql / _down.sql
test/        circula/ y multas/ (con portal simulado)
public/      página de prueba de multas (solo fuera de producción)
```

Para agregar otro estado en multas, crea un módulo en `src/modulos/multas/fuentes/` con `iniciar()` y `consultar()` y regístralo en `fuentes`.

## Migraciones

```bash
npm run db:up                                        # aplica todos los _up en orden
npm run db:down -- 2026_12_07_crear_tablas_multas    # deshace una migración
```

## Tests

```bash
npm test                                            # unitarios + API (repos en memoria, portal simulado)
DB_USER=root DB_TEST_NAME=migarage_test npm test    # además, integración con MySQL real (base vacía)
```

## Pendiente antes de producción

1. **Calibrar el parser de multas con HTML real** (con y sin multas). Arranca con `DEBUG_HTML_DIR=./muestras` y ajusta `MAPA` / `interpretar()` en `src/modulos/multas/fuentes/cdmx.js`.
2. **Validar las reglas de contingencia** contra el programa vigente de la CAMe.
3. **Monitoreo:** alerta si sube la tasa de `RESPUESTA_NO_RECONOCIDA` (indica que el portal cambió).
