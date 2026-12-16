# migarage-api

API de la app Migarage. Un solo servicio, con consultas limitadas por ahora a Ciudad de México:

- **circulación**: dice si un vehículo circula en CDMX (Hoy No Circula, contingencias Fase I/II, horario 05:00–22:00, zona `America/Mexico_City`).
- **multas**: consulta infracciones de CDMX en el portal de la SAF (con CAPTCHA que teclea el usuario) y de Morelos en el registro estatal importado desde su CSV oficial.
- **consulta general**: agrega circulación, días restringidos, multas CDMX y calendario de verificación 2027 en una sola respuesta.
- **verificación**: sirve el calendario 2027 de CDMX desde el mismo servidor.

Stack: Node ≥ 22, Express 5, MySQL 8 / MariaDB (`mysql2`). El diseño completo está en [docs/DISENO.md](docs/DISENO.md).

## Docker local

Desde esta carpeta, inicia la API y MySQL con:

```bash
docker compose up --build
```

La página se sirve en `http://localhost:3006/` y la comprobación de salud está en `/salud`. Docker Compose crea un volumen persistente `migarage_mysql` y ejecuta las migraciones antes de arrancar la API. Las credenciales predeterminadas del Compose son solo para desarrollo local; puedes cambiarlas con `MIGARAGE_DB_USER`, `MIGARAGE_DB_PASSWORD`, `MIGARAGE_DB_NAME` y `MIGARAGE_DB_ROOT_PASSWORD` en `.env`.

Para una demostración rápida sin iniciar MySQL, ejecuta `npm run demo`. Este modo usa almacenamiento temporal en memoria y sirve el token de `DEMO_ACCESS_TOKEN` precargado en la página. Se pierden las consultas guardadas al apagar el proceso.

## Desplegar en Railway

Configura el directorio raíz del servicio en `migarage-api`. Railway usará el `Dockerfile`, aplicará `npm run db:up` antes de cada despliegue y comprobará `/salud`.

Agrega un servicio **MySQL** en el mismo proyecto Railway y referencia sus variables en el servicio de la API:

```text
MYSQL_URL=${{MySQL.MYSQL_URL}}
JWT_SECRET=<el mismo secreto HS256 que usa la aplicación>
ADMIN_API_KEYS=<clave privada para las rutas administrativas; opcional>
DEMO_ACCESS_TOKEN=<JWT firmado con JWT_SECRET para precargar la página; opcional, solo demo>
```

Reemplaza `MySQL` por el nombre real del servicio de base de datos. La API entiende `MYSQL_URL` y también las variables individuales `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD` y `MYSQLDATABASE`. Railway mantiene la base en un servicio persistente separado; no guardes MySQL dentro del contenedor de la API, porque los contenedores de despliegue se reemplazan. El Compose local sí incluye MySQL en otro contenedor con volumen persistente.

Railway asigna el puerto mediante `PORT`. El contenedor sirve la página en producción; las rutas de consulta requieren un JWT válido firmado con el mismo `JWT_SECRET` de la app.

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
| `/v1/circulacion/...`, `/v1/multas/...`, `/v1/verificacion/...` | `Authorization: Bearer <JWT del backend de la app>` (HS256 con `JWT_SECRET` o RS256/ES256 con `JWT_PUBLIC_KEY`) |
| `/v1/multas/admin/...` | `X-Admin-Key` (importación del registro de Morelos) |
| `/v1/consulta-general/...` | El mismo JWT; se reenvía a circulación/multas y se valida aquí antes de consultar calendario. |
| `/v1/circulacion/admin/...` | `X-Admin-Key: <una de ADMIN_API_KEYS>` |
| `/salud` | pública |

Límites por usuario (`sub` del JWT): 60 peticiones/min en general y 5 consultas nuevas de multas/min. Además, como máximo 3 peticiones simultáneas al portal en todo el servicio.

Errores, siempre con el mismo formato: `{ "error": { "codigo": "...", "mensaje": "..." } }`. Cada respuesta trae el encabezado `X-Request-Id`.

## Circulación

### `POST /v1/circulacion/consultas`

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

### `POST /v1/circulacion/dias-no-circula`

```json
{ "placa": "MAB1235", "holograma": "1", "desde": "2026-11-30", "dias": 30 }
```

Devuelve las fechas en que no circula (hasta 90 días), con sus motivos y la regla en texto.

La `placa` debe tener de 5 a 8 caracteres alfanuméricos e incluir un dígito (se ignoran espacios y guiones), igual en toda la API.

Errores: `PLACA_REQUERIDA` / `PLACA_INVALIDA` / `HOLOGRAMA_INVALIDO` / `FECHA_INVALIDA` / `HORA_INVALIDA` / `DIAS_INVALIDO` 400 · `HOLOGRAMA_REQUERIDO` 422. En administración también: `VEHICULO_NO_ENCONTRADO` / `CONTINGENCIA_NO_ENCONTRADA` / `SUSPENSION_NO_ENCONTRADA` 404 · `FASE_INVALIDA` / `PARIDAD_INVALIDA` / `PARIDAD_REQUERIDA` / `RESTRICCIONES_INVALIDAS` / `TERMINACIONES_INVALIDAS` / `MOTIVO_REQUERIDO` / `REGLAS_INVALIDAS` 400 · `SIN_FUENTE` 409.

## Multas

### 1) `POST /v1/multas/consultas`

```json
{ "placa": "ABC-1234", "estado": "CMX", "forzar": false }
```

`estado` es la clave ISO (`CMX`, `MOR`); también acepta `cdmx` o el nombre (`morelos`). Por defecto `CMX`.

- `202`: `{ "estatus": "requiere_captcha", "consulta_id": "uuid", "captcha": { "mime", "base64", "data_uri" }, "expira_en_segundos": 240 }`
- `200`: resultado guardado de hace menos de 30 min (`desde_cache: true`). Con `"forzar": true` se ignora la caché.
- Con `MOR` la respuesta es siempre `200` sin CAPTCHA: se busca en el registro importado.

### 2) `POST /v1/multas/consultas/{consulta_id}/captcha`

```json
{ "captcha": "K7P2Q" }
```

- `200`: `{ "estatus": "completada", "total_multas", "monto_total", "multas": [...], ... }`. El resultado se guarda en MySQL.
- `422 CAPTCHA_INCORRECTO`: trae un CAPTCHA nuevo para el mismo `consulta_id` (hasta 3 reintentos).
- Solo el usuario que inició la consulta puede continuarla. Para cualquier otro, la respuesta es `404`.

### Forma del resultado (todas las fuentes)

```json
{
  "estatus": "completada", "desde_cache": false,
  "estado": "MOR", "placa": "ABC123", "fuente": "Sistema estatal de infracciones de Morelos", "consultado_en": "2026-12-16T22:23:31.664Z",
  "cobertura": "completa", "mensaje_cobertura": null,
  "total_multas": 1, "monto_total": 250,
  "multas": [{ "folio", "fecha", "motivo", "monto", "monto_numero", "estatus", "autoridad", "autoridad_tipo", "municipio" }]
}
```

`cobertura` dice si se puede confiar en que se ven todas las multas: `completa`, `parcial` o `no_disponible`. **Si no es `completa`, un resultado sin multas no significa que la placa no tenga multas**; `mensaje_cobertura` lo explica. CDMX agrega sus campos propios (`infracciones`, `sanciones_ambientales`, `tenencia`, `tarjeta_circulacion`…) y Morelos agrega `ultima_sincronizacion`.

### `GET /v1/multas/estados`

Estados con consulta de multas y su tipo de fuente: `interactiva` (portal con CAPTCHA) o `registro` (datos importados).

### `GET /v1/multas/{placa}?estado=CMX`

Sin pedir CAPTCHA. Con CDMX devuelve el último resultado guardado (`404 SIN_CONSULTAS` si nunca se consultó); con Morelos consulta el registro al momento.

### `POST /v1/multas/admin/importaciones?estado=MOR` (`X-Admin-Key`)

Carga el registro oficial de Morelos. El cuerpo es el CSV tal cual, con `Content-Type: text/csv` (máximo `MULTAS_CSV_MAX`, 10 MB por defecto):

```bash
curl -X POST "https://.../v1/multas/admin/importaciones?estado=MOR" \
  -H "X-Admin-Key: ..." -H "Content-Type: text/csv" --data-binary @infracciones.csv
```

Encabezados: `external_id`, `folio`, `plate`, `description`, `amount_mxn`, `occurred_at`, `status`, `issuing_authority_type`, `issuing_authority_name`, `municipality` (o sus equivalentes en español: `id_externo`, `placa`, `motivo`, `monto`, `fecha`, `estatus`, `autoridad_tipo`, `autoridad`, `municipio`). Cada fila necesita placa válida, motivo y `external_id` o `folio` para no duplicarse entre importaciones.

Respuesta `201`: `{ importacion_id, estado, estatus, estado_fuente, leidas, insertadas, rechazadas, errores: [{ fila, codigo, mensaje }] }`.

- Sin filas rechazadas: `estatus: "exito"` y la fuente queda `disponible` (**cobertura completa**). Importa solo el padrón completo: un archivo parcial importado sin errores haría que la API afirme "sin multas".
- Con rechazos: `parcial`, y la cobertura queda `parcial`.
- Si no se guardó ninguna fila: `fallida`, y la fuente conserva su estado anterior.
- Las filas se insertan o actualizan por `external_id`; una importación no borra multas que ya no vengan en el archivo.

### Consulta desde la página integrada

La consulta general y el formulario están limitados a Ciudad de México (`CMX`). Las consultas de multas usan el portal de la SAF y pueden requerir que la persona resuelva su CAPTCHA.

En Flutter: `Image.memory(base64Decode(r['captcha']['base64']))`. Usa un timeout HTTP de unos 30 s en el paso 2.

Errores: `PLACA_INVALIDA` / `ESTADO_INVALIDO` / `ESTADO_NO_SOPORTADO` / `CAPTCHA_REQUERIDO` 400 · importación: `CSV_REQUERIDO` / `CSV_INVALIDO` / `IMPORTACION_NO_SOPORTADA` 400 · `CONSULTA_NO_ENCONTRADA` / `SIN_CONSULTAS` 404 · `CAPTCHA_INCORRECTO` / `SESION_EXPIRADA` / `PLACA_RECHAZADA` 422 · `DEMASIADAS_PETICIONES` 429 · `PORTAL_NO_DISPONIBLE` / `RESPUESTA_NO_RECONOCIDA` 502 · `SERVICIO_OCUPADO` 503 · `TIEMPO_AGOTADO` 504.

## Verificación

### `GET /v1/verificacion/estados`

Estados con calendario de verificación disponible: `{ "total": 1, "datos": [{ "clave": "CMX", "nombre": "Ciudad de México" }] }`.

### `GET /v1/verificacion/calendario?estado=CMX&placa=ABC1234&tipo_vehiculo=particular`

`estado` es la clave ISO de 3 letras del estado de registro (también acepta `cdmx` y `edomex`). `tipo_vehiculo` acepta `particular`, `transporte_publico` o `carga`. `municipio` es opcional y sirve cuando una regla oficial depende de él.

```json
{
  "estado": { "clave": "CMX", "nombre": "Ciudad de México", "base": "estado_registro" },
  "placa": "ABC1234", "tipo_vehiculo": "particular", "municipio": null, "anio": 2027,
  "verificacion": { "estatus": "pendiente", "terminacion": "4", "periodo": null, "tipo_programa": null, "fuente": null, "mensaje": "No hay un periodo 2027 cargado..." }
}
```

`estatus`: `programada`, `exento`, `voluntaria`, `pendiente`, `no_aplica` o `desconocido`. Sin un periodo cargado la respuesta es `pendiente`: nunca se inventan fechas ni se interpreta la falta de datos como exención. Los periodos se cargan en `src/contextos/verificacion/infraestructura/persistencia/calendarios-2027.js`, siempre con su `fuente` oficial; un periodo mal cargado impide arrancar la API.

Errores: `PLACA_REQUERIDA` / `PLACA_INVALIDA` · `ESTADO_REQUERIDO` / `ESTADO_INVALIDO` / `ESTADO_NO_SOPORTADO` · `TIPO_VEHICULO_REQUERIDO` / `TIPO_VEHICULO_INVALIDO` · `MUNICIPIO_INVALIDO`, todos 400.

## Consulta general

### `GET /v1/consulta-general/estados`

Devuelve el mismo catálogo que `GET /v1/verificacion/estados`.

### `POST /v1/consulta-general/placa`

Recibe una placa y consulta en paralelo circulación actual, los próximos 30 días restringidos, multas CDMX y el calendario de verificación. Los errores de cada API se devuelven dentro de su sección para permitir resultados parciales.

```json
{
  "placa": "ABC1234",
  "holograma": "1",
  "estado_registro": "CMX",
  "tipo_vehiculo": "particular",
  "municipio": ""
}
```

`holograma` es obligatorio (`00`, `0`, `1`, `2` o `exento`). Por ahora, `estado_registro` y `estado_multas` aceptan solo `CMX`. `tipo_vehiculo` acepta `particular` (por defecto), `transporte_publico` o `carga`.

La respuesta tiene `estado_general` (`completo`, `parcial` o `no_disponible`) y `servicios` con `circulacion`, `dias_no_circula`, `multas`, `verificacion` y `tenencia`. Multas puede venir en estado `requiere_captcha`.

### `POST /v1/consulta-general/multas/{consulta_id}/captcha`

Continúa una consulta de multas iniciada por la ruta general:

```json
{ "captcha": "K7P2Q" }
```

La consulta general obtiene la verificación del calendario servido en el mismo proceso. `MIGARAGE_INTERNAL_URL` permite cambiar la URL interna de este servicio (por defecto `http://127.0.0.1:$PORT`, puerto 3006). `CONSULTA_GENERAL_TIMEOUT_MS` ajusta el timeout por cada servicio (25 segundos por defecto). Ya no es necesario iniciar `verification-calendar-api-2027` por separado ni configurar `VERIFICATION_API_URL`.

No hay una API independiente de tenencias. El agregador informa el dato solo cuando viene incluido en la respuesta de multas; de otro modo devuelve `tenencia.estado: "sin_fuente"`.

## Administración de circulación (`X-Admin-Key`)

| Método y ruta | Body |
|---|---|
| `PUT` / `GET` / `DELETE /v1/circulacion/admin/vehiculos/:placa` | `{ "holograma": "1", "discapacidad": false }` (corrección manual) |
| `POST /v1/circulacion/admin/contingencias` | `{ "fecha", "fase": 1, "paridad": "impar", "terminaciones_engomado"?, "restricciones"?, "notas"? }` |
| `GET /v1/circulacion/admin/contingencias?desde&hasta` · `DELETE /v1/circulacion/admin/contingencias/:fecha` | |
| `POST /v1/circulacion/admin/contingencias/sincronizar` | Lee la fuente automática en ese momento |
| `POST` / `GET /v1/circulacion/admin/suspensiones` · `DELETE /v1/circulacion/admin/suspensiones/:fecha` | `{ "fecha", "motivo" }` |
| `GET` / `PUT /v1/circulacion/admin/reglas` | El PUT reemplaza todas las reglas (se valida completo, en una transacción) |

Las reglas viven en las tablas `reglas_*` y se cachean 60 s (`REGLAS_TTL_SEG`). Un `PUT /v1/circulacion/admin/reglas` se aplica de inmediato.

## Estructura

```
src/
  server.js  app.js
  compartido/dominio/   Placa, Holograma, EntidadFederativa, ErrorDominio
  contextos/            arquitectura hexagonal: dominio/ · aplicacion/ · infraestructura/ (ver contextos/README.md)
    verificacion/
  comun/     auth, errores, placa, límites, ttl-store        (en migración)
  db/        pool compartido y migraciones
    circulacion/        Hoy No Circula, contingencias, suspensiones y reglas (con monitor de contingencias)
    multas/             portal SAF CDMX (CAPTCHA) y registro importado de Morelos
  modulos/consulta-general/                                         (en migración)
BD/Juan/     migraciones AAAA_MM_DD_<nombre>_up.sql / _down.sql
test/        arquitectura, compartido/, verificacion/, circulacion/, multas/ (con portal simulado), consulta-vehicular/
public/      página web servida por la API cuando SERVIR_FRONTEND=true
```

Para agregar otro estado en multas, implementa el puerto `FuenteInteractiva` (portal en vivo) o usa `crearFuenteRegistro` (datos importados) y regístralo con su clave ISO en `src/contextos/multas/infraestructura/modulo.js`. Los contratos están en `src/contextos/multas/aplicacion/puertos.js`.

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

## Pendiente antes de ampliar cobertura

1. **Calibrar el parser de multas con HTML real** (con y sin multas). Arranca con `DEBUG_HTML_DIR=./muestras` y ajusta `MAPA` / `interpretar()` en `src/contextos/multas/infraestructura/externos/cdmx/FuenteCdmx.js`.
2. **Validar las reglas de contingencia** contra el programa vigente de la CAMe.
3. **Monitoreo:** alerta si sube la tasa de `RESPUESTA_NO_RECONOCIDA` (indica que el portal cambió).
