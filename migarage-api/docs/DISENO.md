# Diseño: API unificada de Migarage

Estado: **implementado (v0.2, arquitectura hexagonal)** · 2026-12-16

Unifica en un solo servicio lo que eran cinco proyectos: `circula`, `multas-api`, `verification-calendar-api-2027`, `morelos-state-system-api` y `edomex-traffic-api`. Esos proyectos se borraron del repo y siguen disponibles en el historial de git. Los contratos HTTP están en el [README](../README.md); este documento explica cómo está construido y por qué.

## 1. Decisiones

| Tema | Decisión |
|---|---|
| Forma del sistema | **Un solo servicio** Node (un proceso, un puerto), organizado por contextos delimitados (DDD) con arquitectura hexagonal |
| Lenguaje | JavaScript ESM con tipos en JSDoc (`jsconfig.json` con `checkJs`). Sin paso de compilación |
| Contrato | Todo bajo `/v1`, en español: rutas, campos (`snake_case`) y códigos de error |
| Cliente | App Flutter y la página `public/index.html`. Nada estaba en producción, así que el contrato se pudo cambiar |
| Autenticación | JWT emitido por el **backend propio** de la app; la API solo lo valida. Administración con `X-Admin-Key` |
| Vehículos del usuario | Se registran en `flota` (`clientes_vehiculos`), por `sub` del JWT. Una tarea diaria a la 1:00 los sincroniza y la app lee de la base, no de las páginas externas ([flota.md](flota.md)) |
| Estados | CDMX en todos los servicios; Morelos en multas (registro importado). Estado de México no soportado: no hay fuente autorizada ([fuentes-de-multas.md](fuentes-de-multas.md)) |
| Placa | Una sola regla: 5 a 8 caracteres alfanuméricos con al menos un dígito |
| Despliegue | 1 instancia (Docker o pm2) detrás de nginx con HTTPS |
| Consultas externas | Portal SAF y proveedor REPUVE: **una vez al día por vehículo** (día de CDMX). La regla vive en `compartido/dominio/VigenciaDiaria.js` y la aplica cada caso de uso; la caché es el propio historial en MySQL |

## 2. Contextos

| Contexto | Ruta | Responsabilidad |
|---|---|---|
| `circulacion` | `/v1/circulacion` (+ `/admin`) | Hoy No Circula: reglas, contingencias, suspensiones y monitor de la fuente de contingencias |
| `multas` | `/v1/multas` (+ `/admin`) | Multas por estado. Fuentes `interactiva` (portal SAF CDMX con CAPTCHA) y `registro` (Morelos, importado de CSV) |
| `verificacion` | `/v1/verificacion` | Calendario de verificación de CDMX: sirve 2026 (Gaceta Oficial) hasta que se publique el de 2027 |
| `flota` | `/v1/flota` (+ `/admin`) | Vehículos de los clientes: registro, sincronización diaria contra los demás contextos y lectura de lo guardado |
| `consulta-vehicular` | `/v1/consulta-vehicular` | Una sola consulta por placa: circulación y verificación al momento; multas y REPUVE desde `flota` |

El núcleo compartido (`src/compartido/dominio`) tiene los conceptos que usan varios contextos: `Placa`, `Holograma`, `EntidadFederativa` (claves ISO 3166-2:MX, alias y nombres sin acentos), `TipoVehiculo` y `ErrorDominio`.

## 3. Capas y reglas de dependencia

```
src/
  composicion.js     raíz de composición: elige adaptadores y conecta los contextos
  app.js             monta HTTP (middlewares, rutas, errores) sobre los contextos armados
  server.js          arranque: MySQL o memoria (DEMO_MODE), monitor de contingencias, apagado ordenado
  migrar.js          migraciones de BD/Juan
  compartido/
    dominio/         objetos de valor comunes
    infraestructura/ http/ (auth, errores, estado-http) · limite · ttl-store · mysql/pool
  contextos/<contexto>/
    dominio/         reglas de negocio puras: sin paquetes, sin node:, sin E/S
    aplicacion/      casos de uso + puertos (contratos en JSDoc)
    infraestructura/ adaptadores: http/, persistencia/ (MySQL y memoria), externos/, modulo.js
```

- Las dependencias apuntan hacia dentro: infraestructura → aplicación → dominio.
- `dominio/` y `aplicacion/` no importan otros contextos ni paquetes. Los contextos se conectan en infraestructura o en `composicion.js`.
- Fuera de `compartido/` y `contextos/` solo hay puntos de arranque.
- `test/arquitectura.test.js` comprueba estas reglas en cada `npm test`.

**Errores.** El dominio lanza `ErrorDominio(codigo, mensaje, detalle)` sin conocer HTTP. `compartido/infraestructura/http/estado-http.js` es la única tabla que traduce códigos a estados (`*_NO_ENCONTRADO` → 404, el resto 400 salvo excepciones). Los 500 no exponen su mensaje; los 502/504 sí, porque explican qué falló afuera.

**Ensamblado.** Cada contexto tiene `infraestructura/modulo.js`, que construye sus casos de uso con los adaptadores recibidos y devuelve `{ casos, rutas…, salud }`. `composicion.js` arma los cuatro; las pruebas usan `componerContextos` con adaptadores en memoria y fuentes simuladas.

**Consulta vehicular.** Define sus propios puertos (`ConsultorCirculacion`, `ConsultorMultas`, `ConsultorVerificacion`) y la infraestructura los implementa llamando en proceso a los casos de uso de los otros contextos. Antes se llamaba a sí misma por HTTP. Cada sección usa el mismo JSON que la ruta propia del servicio, y un servicio que falla queda `no_disponible` sin tumbar la consulta.

## 4. Multas

### Flujo con CAPTCHA (CDMX)

```
App ── POST /v1/multas/consultas {placa, estado:"CMX"} ──► API ── abre sesión + baja CAPTCHA ──► portal
App ◄── 202 {consulta_id, captcha.data_uri, expira_en_segundos: 240}
(la persona teclea el CAPTCHA)
App ── POST /v1/multas/consultas/{id}/captcha {captcha} ──► API ── consulta ──► portal
App ◄── 200 {cobertura, total_multas, monto_total, multas[]}   → se guarda en MySQL
     o  422 CAPTCHA_INCORRECTO + CAPTCHA nuevo (mismo id, hasta 3 reintentos)
```

- Una `consulta_id` solo la continúa el mismo `sub` del JWT que la creó (`ConsultaPendiente`); para cualquier otro es `404`.
- Las sesiones del portal (cookies + CSRF) viven en memoria (`TtlStore`, 4 min). Si el proceso se reinicia a mitad de una consulta, la persona vuelve a empezar.
- Los resultados se guardan en `multas_consultas` (JSON completo) y `multas_detalle`; de ahí sale el resultado del día (ver abajo) y sobrevive reinicios.

### Registro importado (Morelos)

Un admin sube el CSV oficial a `POST /v1/multas/admin/importaciones?estado=MOR`. Las filas se insertan o actualizan por `external_id`/`folio` en `multas_registro`, y cada importación queda en `multas_importaciones`. La consulta es inmediata y sin CAPTCHA.

### Cobertura

Todas las fuentes responden con la misma forma más `cobertura` (`completa`, `parcial`, `no_disponible`). Solo con `completa` un resultado vacío significa "sin multas". En Morelos la cobertura sale del estado de la fuente:

- importación sin rechazos → `disponible` → cobertura completa;
- con rechazos → `parcial`;
- sin filas guardadas → la fuente conserva su estado anterior.

## 5. Autenticación y límites

- **Bearer JWT** en todo `/v1` salvo `/admin`: HS256 (`JWT_SECRET`) o RS256/ES256 (`JWT_PUBLIC_KEY`), más `JWT_ISSUER` y `JWT_AUDIENCE`. En producción el arranque falla si no hay clave.
- **X-Admin-Key** en `/v1/circulacion/admin`, `/v1/multas/admin` y `/v1/flota/admin`, comparada en tiempo constante.
- **Límites por `sub`** (en memoria):
  - 60 peticiones/min en general;
  - 5 consultas nuevas de multas/min, compartidas entre `/v1/multas/consultas` y `/v1/consulta-vehicular/placa`;
  - como máximo 3 consultas simultáneas al portal SAF en todo el servicio.
- nginx agrega un límite por IP como segunda barrera.
- **Una consulta externa por vehículo y día.** Multas CDMX y REPUVE reutilizan el último resultado confirmado si es del mismo día de CDMX, para cualquier usuario; no existe `forzar`. Multas lo revisa también al resolver un CAPTCHA (otra persona pudo completar la misma placa mientras tanto) y REPUVE une las peticiones simultáneas del mismo vehículo en una sola llamada al proveedor (en memoria: con varias instancias haría falta un candado compartido). Los fallos no se reutilizan. Circulación y verificación no se cachean: no llaman a nada externo por petición y deben reflejar una contingencia en cuanto se registra.

## 6. Datos (un solo MySQL)

| Migración | Tablas |
|---|---|
| `2026_11_30_crear_tablas_circula` / `_reglas` | `vehiculos`, `contingencias`, `suspensiones`, `reglas_*` |
| `2026_12_07_crear_tablas_multas` | `multas_consultas`, `multas_detalle` |
| `2026_12_16_crear_tablas_multas_registro` | `multas_fuentes_registro`, `multas_registro`, `multas_importaciones`; cambia `estado` `'cdmx'` → `'CMX'` |
| `2026_12_22_crear_tablas_vehiculos_clientes` | `clientes_vehiculos`, `multas`, `repuve_consultas`, `verificacion_boletas` |

## 7. Pendiente antes de producción

1. **Probar los adaptadores MySQL contra una base real:** `DB_USER=root DB_TEST_NAME=migarage_test npm test`. Las migraciones de 2026-12-16 y `RegistroMultasMysql` no se han ejecutado contra MySQL.
2. **Calibrar el parser de la SAF con una respuesta real con multas** (`DEBUG_HTML_DIR`). Hoy hay muestras reales sin multas en `test/multas/muestras/`.
3. **Validar las reglas de contingencia** contra el programa vigente de la CAMe.
4. **Cargar el calendario de verificación 2027** cuando se publique oficialmente y poner `VERIFICACION_ANIO=2027` (hoy se sirve el de 2026).
5. **Actualizar la app Flutter** al contrato `/v1` en español.

## 8. Riesgos

- **El portal SAF cambia su HTML.** Se nota como un aumento de `RESPUESTA_NO_RECONOCIDA`: hay que monitorearlo y alertar.
- **Términos de uso del portal y volumen de consultas.** El límite de concurrencia y la caché reducen la carga; conviene revisarlo legalmente antes de escalar.
- **Importación de Morelos.** Un archivo parcial importado sin errores haría que la API afirme "sin multas". Importa solo el padrón completo.
- **Una sola instancia.** Las consultas de multas en curso y los límites viven en memoria. Para escalar, mueve `AlmacenPendientes` y los límites a Redis: ya son puertos o módulos aislados.
