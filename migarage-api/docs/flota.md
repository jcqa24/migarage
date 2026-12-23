# Flota: vehículos de los clientes y sincronización diaria

El contexto `flota` guarda las placas de los clientes y lo último que se sabe de cada una. **La app lee de estas tablas; las páginas externas solo las consulta la sincronización diaria o un operador.**

Las tablas viven en la base del aplicativo de SIGEV (`grupogevhe_aplicativo_test` en pruebas).

## Tablas (`BD/Juan/2026_12_22_crear_tablas_vehiculos_clientes_up.sql`)

- `clientes_vehiculos`: una fila por cliente y placa. Tipo (`auto`/`moto`), día que no circula, estado de multas por entidad (`multas_cdmx_estado`, `multas_edomex_estado`, `multas_morelos_estado`), `tenencia_estado`, `repuve_estado` y fecha de cada dato.
- `multas`: el detalle, una fila por multa, ligada al vehículo y a la entidad.

| Estado de multas | Significado |
|---|---|
| `pendiente` | Aún no hay un dato confirmado |
| `al_dia` | Consulta con cobertura completa y sin multas |
| `con_multas` | Hay multas; el detalle está en `multas` |
| `no_disponible` | La fuente respondió, pero no permite afirmar que no hay multas |
| `sin_fuente` | No existe de dónde consultarlo; `total` y `monto_total` van en 0, sin confirmar |

Si una consulta falla, se conserva el último dato confirmado con su fecha (`consultado_en`) y el motivo queda en `errores_sincronizacion`.

## Sincronización

Corre todos los días a la 1:00 de `America/Mexico_City`, de una placa en una, dentro del proceso de la API (`sincronizador-diario.js`). También corre al arrancar, solo para los vehículos que no se han intentado desde la última 1:00, por si el servidor estaba apagado. Con varias réplicas hay que moverla a un worker único o agregar un candado compartido.

| Dato | De dónde sale | ¿Automático a la 1:00? |
|---|---|---|
| Día que no circula | Reglas locales (solo autos) | Sí; también al registrar |
| Multas Morelos | Registro importado por CSV | Sí, si ya se importó |
| REPUVE | Proveedor autorizado (`REPUVE_API_URL`) | Sí, si está configurado |
| Multas CDMX y tenencia | Portal SAF, que pide CAPTCHA | **No**: queda `REQUIERE_CAPTCHA` hasta que un operador lo teclee |
| Multas Estado de México | No hay fuente | Se llena con 0 multas y estado `sin_fuente` |

Con `MULTAS_CAPTCHA_CONSOLA=true` la sincronización espera hasta 4 minutos por placa a que alguien teclee el CAPTCHA en la terminal: no lo actives si nadie va a estar ahí.

## API de la app (Bearer)

El dueño (`cliente_id`) es `ent_contribuyente.id` de SIGEV: el `sub` del JWT de la app; nunca se toma del cuerpo. El token debe traer `tipo_usuario: "contribuyente"`, si no responde `403 SOLO_CONTRIBUYENTES` (también `/v1/consulta-vehicular`), porque los empleados (`users`) reciben tokens con el mismo secreto e id que se repiten.

- `POST /v1/flota/vehiculos`: `{ "placa", "tipo_vehiculo": "auto|moto", "holograma", "estado_registro": "CMX", "discapacidad": false }`. `holograma` es obligatorio en autos. Si la placa ya estaba, actualiza sus datos.
- `GET /v1/flota/vehiculos` y `GET /v1/flota/vehiculos/{placa}`
  Incluyen `verificacion` (`estatus`, `anio`, `periodo`, `tipo_programa`, `fuente`, `mensaje`), que se calcula al leer con el calendario local. En motos, o en estados sin calendario, el `estatus` es `desconocido`.
  `verificacion.estado` es `no_verificado` hasta que el cliente sube la boleta del semestre en curso (`semestre`, p. ej. `2026-2`); al cambiar de semestre vuelve a `no_verificado`. En motos es `null`. Nadie revisa la boleta: basta con subir un archivo válido.
- `PUT /v1/flota/vehiculos/{placa}/verificacion/boleta`: el cuerpo es el archivo tal cual (JPG, PNG o PDF, máximo 5 MB). Volver a subirla reemplaza la anterior. Responde el vehículo, ya `verificado`.
- `GET /v1/flota/vehiculos/{placa}/verificacion/boleta`: descarga la boleta de este semestre.
- `DELETE /v1/flota/vehiculos/{placa}`: borra el vehículo y sus multas.

`POST /v1/consulta-vehicular/placa` conserva su forma, pero multas, tenencia y REPUVE salen de estas tablas. Si la placa no está registrada por ese cliente, esas secciones responden `VEHICULO_NO_ENCONTRADO`; si aún no hay dato, `PENDIENTE_SINCRONIZACION` o el motivo del último fallo.

`POST /v1/multas/consultas`, su paso de CAPTCHA y `POST /v1/repuve/consultas` responden `409 CONSULTA_EN_VIVO_DESHABILITADA`. `CONSULTAS_EN_VIVO=true` las vuelve a abrir, solo para diagnóstico.

## API del operador (`X-Admin-Key`)

- `POST /v1/flota/admin/vehiculos`: alta desde el backend o el CRM; igual que la de la app, más `cliente_id`.
- `POST /v1/flota/admin/sincronizaciones`: sincroniza todo ahora. Responde `202` y sigue en segundo plano.
- `GET /v1/flota/admin/captchas`: placas cuyas multas esperan un CAPTCHA.
- `POST /v1/flota/admin/vehiculos/{placa}/multas/CMX`: `202` con el CAPTCHA, o `200` si ya hay resultado de hoy.
- `POST /v1/flota/admin/captchas/{consulta_id}` con `{ "captcha" }`: `200` y queda guardado para todos los clientes con esa placa, o `422` con un CAPTCHA nuevo.
