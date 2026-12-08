# Diseño: API unificada de Migarage (circula + multas)

Estado: **aprobado e implementado (v0.1)** · 2026-12-07

## 1. Contexto y decisiones tomadas

| Tema | Decisión |
|---|---|
| Forma del sistema | **Un solo servicio** Node (un proceso, un puerto) con dos módulos: `circula` y `multas` |
| Cliente | App Flutter existente. **Ninguna** de las dos APIs está en producción: podemos ajustar rutas y respuestas |
| Autenticación | JWT emitido por el **backend propio** de la app. La API solo lo valida (no hace login) |
| Vehículos del usuario | Viven en **otro backend**. La app manda `placa`, `holograma` y `discapacidad` **en el body** de cada consulta; esta API no guarda la relación usuario–placa |
| Despliegue | **1 instancia en VPS** con pm2 detrás de nginx (HTTPS). Sesiones de multas en memoria, detrás de una interfaz que permite cambiarlas a Redis |

Supuestos que tomé por defecto (cámbialos si no aplican):

- Repo nuevo `migarage-api`. Los proyectos `circula/` y `multas/` quedan como referencia hasta terminar la migración.
- Se guardan los resultados de multas en MySQL (historial y caché que sobrevive reinicios).
- El usuario teclea el CAPTCHA en la app (flujo actual de multas).
- Por ahora solo CDMX en multas. La interfaz de "fuentes" queda lista para Edomex, Morelos, etc.
- Notificaciones push: **fase 2**, fuera de este alcance.
- La página de prueba `public/index.html` se sirve solo si `NODE_ENV !== 'production'`. `muestras/` no se versiona.

## 2. Arquitectura

```
 Flutter app ──HTTPS──► nginx (TLS, proxy_read_timeout 60s)
   │  Authorization: Bearer <JWT del backend propio>
   ▼
 migarage-api  (Node 22 + Express 5, pm2, :3006)
 ├─ middlewares comunes: request-id, JSON, auth Bearer, límite por usuario, errores
 ├─ módulo circula ── MySQL (reglas, contingencias, suspensiones)
 │      └─ monitor de contingencias (setInterval, fuente oficial)
 └─ módulo multas ─── portal SAF CDMX (scraping + CAPTCHA)
        ├─ SesionesStore (memoria; interfaz para Redis)
        └─ MySQL (consultas y multas guardadas)

 Backend propio de la app ── firma los JWT (comparte JWT_SECRET o publica la llave pública)
 Panel/ops interno ── X-Admin-Key ──► /v1/admin/...
```

Base técnica: el proyecto `circula` (ya es Express 5 + MySQL + JWT). `multas` se porta de `node:http` a un `express.Router`; su lógica de fuente (`fuentes/cdmx.js`, `lib/html.js`, `lib/cookies.js`) se mueve sin cambios.

## 3. Estructura del repo

```
migarage-api/
├─ package.json            # node >=22; express, mysql2, jsonwebtoken
├─ .env.example            # variables unificadas (sección 7)
├─ BD/Juan/                # migraciones *_up.sql / *_down.sql de ambos módulos
├─ public/                 # página de prueba de multas (solo dev)
├─ src/
│  ├─ server.js            # arranque, monitor, apagado ordenado
│  ├─ app.js               # crearApp({ repos, fuentes, auth... }): monta módulos y errores
│  ├─ comun/
│  │  ├─ auth.js           # crearAuthBearer, crearAuthAdmin (de circula)
│  │  ├─ errores.js        # ErrorApi + manejador único { error: { codigo, mensaje } }
│  │  ├─ placa.js          # normalizarPlaca, validación compartida
│  │  ├─ limite.js         # límite de peticiones por usuario (sub del JWT)
│  │  └─ ttl-store.js      # TtlStore (de multas)
│  ├─ db/
│  │  ├─ pool.js           # un solo pool mysql2 para todo el servicio
│  │  └─ migrar.js
│  └─ modulos/
│     ├─ circula/  rutas.js · admin.js · reglas.js · tiempo.js · repo-mysql.js · repo-memoria.js · contingencias/
│     └─ multas/   rutas.js · servicio.js · repo-mysql.js · repo-memoria.js · fuentes/cdmx.js · lib/
└─ test/ circula/ · multas/ (incluye mock-portal)
```

Cada módulo exporta `crearRutas(deps) → express.Router`, así los tests lo montan con repos en memoria, como ya se hace en circula.

## 4. Endpoints

| Método y ruta | Auth | Notas |
|---|---|---|
| `GET /salud` | pública | Revisa MySQL; lista las fuentes de multas activas |
| `POST /v1/circula/consultas` | Bearer | Body `{ placa, holograma, discapacidad?, fecha?, hora? }`. Sustituye al `GET /v1/circula/:placa` |
| `POST /v1/circula/dias-no-circula` | Bearer | Body `{ placa, holograma, discapacidad?, desde?, dias? }` |
| `POST /v1/multas/consultas` | Bearer | `{ placa, estado }` → `202 requiere_captcha` o `200 completada` (caché) |
| `POST /v1/multas/consultas/:id/captcha` | Bearer | `{ captcha }` → `200` / `422` con CAPTCHA nuevo (hasta 3 reintentos) |
| `GET /v1/multas/:placa?estado=cdmx` | Bearer | **Nuevo.** Último resultado guardado, sin CAPTCHA (`404` si no hay). Para pintar la pantalla al abrir sin pedir CAPTCHA |
| `/v1/admin/...` (vehículos, contingencias, suspensiones, reglas) | X-Admin-Key | Sin cambios respecto a circula |

Las consultas de circula pasaron de GET con query a POST con body porque la app manda los datos del vehículo en el body (un GET con body no lo soportan bien ni `package:http` ni los proxies).

Cambios respecto a multas hoy: se quita `X-API-Key` (la reemplaza el Bearer) y la página de prueba deja de servirse en `/` en producción.

Regla de seguridad nueva: una `consulta_id` solo la puede continuar el mismo `sub` del JWT que la creó (si no coincide, `404 CONSULTA_NO_ENCONTRADA`).

### Flujo de multas en la app

```
App ── POST /v1/multas/consultas {placa} ──► API ── abre sesión + baja CAPTCHA ──► portal
App ◄── 202 {consulta_id, captcha.data_uri, expira_en_segundos: 240}
(usuario teclea el CAPTCHA)
App ── POST /v1/multas/consultas/{id}/captcha {captcha} ──► API ── consulta ──► portal
App ◄── 200 {total_multas, monto_total, multas[]}   → se guarda en MySQL
     o  422 CAPTCHA_INCORRECTO + captcha nuevo (mismo id)
```

En Flutter: `Image.memory(base64Decode(captcha.base64))`, con un timeout HTTP de unos 30 s en el segundo paso (el portal puede tardar hasta 20 s).

## 5. Autenticación y límites

- **Bearer JWT** en todo `/v1/circula` y `/v1/multas`. Se valida con `JWT_SECRET` (HS256) o `JWT_PUBLIC_KEY` (RS256/ES256), más `JWT_ISSUER` y `JWT_AUDIENCE`. Ya está implementado en `circula/src/auth.js`.
- **En producción el arranque falla si no hay clave JWT.** Hoy circula queda abierta si falta: se permite solo en dev.
- **X-Admin-Key** para `/v1/admin`, comparación en tiempo constante (ya existe).
- **Límites por `sub`** (en memoria):
  - general: 60 req/min por usuario
  - multas: 5 consultas nuevas/min por usuario y **máx. 3 consultas simultáneas al portal en todo el servicio**, para no saturar el sitio oficial.
- nginx agrega un límite por IP como segunda barrera.

## 6. Datos (un solo MySQL, BD `migarage`)

Tablas existentes de circula, sin cambios: `vehiculos`, `contingencias`, `suspensiones`, `reglas_*`.

Tablas nuevas de multas (migración `2026_12_xx_crear_tablas_multas_up.sql`):

Ver `BD/Juan/2026_12_07_crear_tablas_multas_up.sql`:

- `multas_consultas`: una fila por consulta (estado, placa, usuario, totales, `resultado` JSON completo, `consultado_en` UTC).
- `multas_detalle`: una fila por multa (folio, fecha, motivo, monto, estatus) para poder detectar multas nuevas.

El resultado completo se guarda en JSON porque el formato del portal aún se está calibrando.

- La caché de 30 min se lee de `multas_consultas` (la última por placa), así sobrevive reinicios.
- Las **sesiones del portal** (cookies + CSRF) quedan en memoria (`TtlStore`, 4 min): son efímeras y no vale la pena guardarlas. Si el proceso se reinicia en medio de una consulta, el usuario recibe `CONSULTA_NO_ENCONTRADA` y vuelve a empezar.
- Con historial por placa, en la fase 2 se pueden detectar "multas nuevas" para notificar.

## 7. Configuración (`.env` unificado)

```
NODE_ENV=production
PORT=3006
DB_HOST= DB_PORT=3306 DB_USER= DB_PASSWORD= DB_NAME=migarage
JWT_SECRET=            # o JWT_PUBLIC_KEY, más JWT_ISSUER / JWT_AUDIENCE
ADMIN_API_KEYS=
REGLAS_TTL_SEG=60
CONTINGENCIA_URL=  CONTINGENCIA_INTERVALO_MIN=15
MULTAS_CACHE_MIN=30  MULTAS_SESION_SEG=240  MULTAS_MAX_CONCURRENTES=3
DEBUG_HTML_DIR=        # solo para calibrar el parser del portal
```

## 8. Decisiones cerradas

1. **Holograma:** la app siempre manda `holograma` y `discapacidad` en el body. La tabla `vehiculos` queda solo como corrección manual de un admin; si la placa está ahí, esos datos ganan (`fuente_holograma: "registro"`).
2. **JWT:** lo firma el backend de la app. La API acepta HS256 (`JWT_SECRET`) o RS256/ES256 (`JWT_PUBLIC_KEY`). Se recomienda RS256.
3. **Repo:** nuevo, `migarage-api`.

## 9. Plan de migración

1. Crear `migarage-api` con circula como base y reacomodarlo en `src/modulos/circula` + `src/comun`. Los tests de circula deben seguir pasando.
2. Portar multas a `express.Router`, cambiar `X-API-Key` por Bearer, agregar el dueño de la `consulta_id` y adaptar `e2e.test.js` (con el mock-portal).
3. Migración SQL de multas + `repo-mysql` + endpoint `GET /v1/multas/:placa`.
4. Límites por usuario y de concurrencia hacia el portal.
5. Despliegue: pm2 + nginx (HTTPS, `proxy_read_timeout 60s`, `trust proxy` = loopback).
6. **Antes de producción (pendiente heredado):** calibrar el parser de multas con HTML real (con y sin multas) usando `DEBUG_HTML_DIR`, y validar las reglas de contingencia contra el programa vigente de la CAMe.

## 10. Riesgos

- **El portal SAF cambia su HTML.** Se nota como un aumento de `RESPUESTA_NO_RECONOCIDA`: hay que monitorearlo y alertar.
- **Términos de uso del portal y volumen de consultas:** el límite de concurrencia y la caché reducen la carga. Conviene revisarlo legalmente antes de escalar.
- **Una sola instancia:** si se reinicia, se pierden las consultas de multas en curso (impacto bajo). Para escalar, mover `SesionesStore` y los límites a Redis.
