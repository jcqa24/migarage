# circula-api

API para saber si un vehículo circula en CDMX según el programa **Hoy No Circula**, las **contingencias ambientales** (Fase I y II), el horario de 05:00 a 22:00 y la zona horaria `America/Mexico_City`.

Stack: Node ≥ 22, Express 5, MySQL 8 / MariaDB (driver `mysql2`).

## Instalación (servidor sin Docker)

```bash
npm ci --omit=dev
cp .env.example .env        # llenar DB_*, JWT_SECRET o JWT_PUBLIC_KEY, ADMIN_API_KEYS
npm run db:up               # aplica las migraciones de BD/Juan (*_up.sql)
npm start                   # puerto 3006 por defecto
```

Para mantenerla viva en el servidor se recomienda `pm2 start src/server.js --node-args="--env-file=.env" --name circula` o un servicio de systemd.

## Autenticación

| Rutas | Mecanismo |
|---|---|
| `/v1/circula/...` | `Authorization: Bearer <JWT de la app>` (se valida con `JWT_SECRET` HS256 o `JWT_PUBLIC_KEY` RS256/ES256) |
| `/v1/admin/...` | `X-Admin-Key: <una de ADMIN_API_KEYS>` |
| `/salud` | pública |

## Consultas

### `GET /v1/circula/:placa`

Indica si el vehículo circula **ahora mismo** en CDMX.

| Query | Uso |
|---|---|
| `holograma` | `00`, `0`, `1`, `2` o `exento`. Solo se usa si la placa **no** está registrada (si falta, la respuesta es 422). |
| `discapacidad` | `true` si la placa no registrada es de discapacidad |
| `fecha` | `YYYY-MM-DD`. Sin `hora`, evalúa el día completo (salvo que sea hoy). |
| `hora` | `HH:MM` |

```json
{
  "placa": "MAB1235", "holograma": "1", "fuente_holograma": "registro",
  "fecha": "2026-11-30", "dia": "lunes", "hora": "09:00", "zona_horaria": "America/Mexico_City",
  "circula": false,
  "restriccion_en_el_dia": true,
  "horario_restriccion": { "inicio": "05:00", "fin": "22:00" },
  "motivos": [{ "tipo": "hoy_no_circula", "descripcion": "Holograma 1, terminación 5 (engomado amarillo): no circula los lunes." }],
  "contingencia": null,
  "programa_suspendido": null
}
```

`circula` toma en cuenta la hora. `restriccion_en_el_dia` dice si hay restricción ese día, sin importar la hora.

### `GET /v1/circula/:placa/dias-no-circula?desde=YYYY-MM-DD&dias=30`

Devuelve la lista de fechas en que el vehículo no circula (hasta 90 días), con sus motivos y la regla en texto. Las contingencias aparecen solo cuando ya están registradas.

## Administración

| Método y ruta | Body |
|---|---|
| `PUT /v1/admin/vehiculos/:placa` | `{ "holograma": "1", "discapacidad": false }` |
| `GET` / `DELETE /v1/admin/vehiculos/:placa` | |
| `POST /v1/admin/contingencias` | `{ "fecha": "2026-12-01", "fase": 1, "paridad": "impar", "terminaciones_engomado": [7,8], "notas": "..." }`. Las restricciones se arman con la tabla `reglas_contingencia`. También se pueden mandar explícitas: `restricciones: [{ "hologramas": ["2"] }, { "hologramas": ["1"], "terminaciones": [1,3,5,7,9] }]` |
| `GET /v1/admin/contingencias?desde&hasta` / `DELETE /v1/admin/contingencias/:fecha` | |
| `POST /v1/admin/contingencias/sincronizar` | Lee la fuente automática en ese momento. |
| `POST /v1/admin/suspensiones` | `{ "fecha": "2026-12-25", "motivo": "..." }`: suspende el Hoy No Circula ordinario (no una contingencia). |
| `GET /v1/admin/suspensiones` / `DELETE /v1/admin/suspensiones/:fecha` | |
| `GET /v1/admin/reglas` | Devuelve todas las reglas del programa. |
| `PUT /v1/admin/reglas` | Reemplaza **todas** las reglas: se manda el mismo objeto que devuelve el GET, ya modificado. Se valida completo y se guarda en una transacción. |

## Reglas (en base de datos)

Las reglas viven en las tablas `reglas_*` y se cargan con la migración [BD/Juan/2026_11_30_crear_tablas_reglas_up.sql](BD/Juan/2026_11_30_crear_tablas_reglas_up.sql). La lógica que las aplica está en [src/reglas.js](src/reglas.js).

| Tabla | Qué define |
|---|---|
| `reglas_generales` | `horario_inicio` / `horario_fin` (05:00 a 22:00) |
| `reglas_terminaciones` | Terminación de placa → día entre semana (1 = lunes … 5 = viernes) y engomado |
| `reglas_hologramas` | Por holograma: `restringe_entre_semana` y `exento_total` (circula incluso en contingencia) |
| `reglas_sabados` | Sábados en que no circula: holograma + paridad (`par`, `impar`, `todas`) + número de sábado (1-5) |
| `reglas_contingencia` | Por fase y holograma, el criterio: `todas`, `paridad` (la par/impar del comunicado) o `engomado_dia`. Un holograma sin fila circula en esa fase. |

- La API **cachea las reglas 60 s** (`REGLAS_TTL_SEG`). Un cambio hecho con `PUT /v1/admin/reglas` se aplica de inmediato. Uno hecho directo en la BD tarda hasta 60 s.
- Las placas de discapacidad están exentas siempre. Es un dato del vehículo, no una regla.
- Al registrar una contingencia se guardan sus restricciones concretas. Por eso, cambiar las reglas después no altera las contingencias que ya están registradas.
- **Las reglas de contingencia iniciales hay que validarlas** contra el programa vigente de la CAMe.

## Migraciones de base de datos

Los scripts SQL viven en [BD/Juan/](BD/Juan/). Cada cambio tiene dos archivos con la fecha como prefijo:

- `AAAA_MM_DD_<nombre>_up.sql`: aplica el cambio. Se escribe idempotente (`IF NOT EXISTS`, `INSERT IGNORE`).
- `AAAA_MM_DD_<nombre>_down.sql`: lo deshace.

```bash
npm run db:up                                        # aplica todos los _up en orden
npm run db:down -- 2026_11_30_crear_tablas_reglas    # deshace una migración
```

## Tests

```bash
npm test                                         # reglas + API (repo en memoria)
DB_USER=root DB_TEST_NAME=circula_test npm test  # además, integración con MySQL real
```
