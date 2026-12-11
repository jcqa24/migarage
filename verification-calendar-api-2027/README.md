# API de calendario de verificación vehicular 2027

## Alcance
Esta versión responde únicamente cuándo le corresponde verificar a un vehículo, usando como referencia el **estado donde está registrado**.

No consulta multas, adeudos, historial, resultados de pruebas ni vigencia de hologramas.

## Entrada
`GET /api/v1/verification/calendar?state=CMX&plate=ABC1234&vehicleType=private`

Parámetros:
- `state`: clave de tres letras del estado de registro.
- `plate`: placa del vehículo.
- `vehicleType`: `private`, `public_transport` o `cargo`.
- `municipality`: opcional; úsalo cuando una regla oficial dependa del municipio.

## Estados de respuesta
- `scheduled`: se encontró un periodo oficial aplicable.
- `exempt`: una regla oficial confirma exención.
- `voluntary`: aplica un programa voluntario.
- `pending`: calendario o regla pendiente de publicación/carga.
- `not_applicable`: fuente oficial confirma que no aplica.
- `unknown`: datos insuficientes o regla no determinada.

El código inicial devuelve `pending` cuando todavía no existe un periodo 2027 cargado. No interpreta la ausencia de datos como exención.

## Instalación
Requiere Node.js 22 o superior.
```bash
npm install
cp .env.example .env
npm run dev
```
Swagger: `http://localhost:3000/docs`
Salud: `http://localhost:3000/health`
Estados: `http://localhost:3000/api/v1/states`

## Base de datos
Ejecuta `database/schema.sql` en MySQL 8. El esquema está preparado, pero esta primera versión todavía utiliza un catálogo de calendarios en memoria (`src/data/calendars.js`) y no conecta consultas a MySQL.

## Cargar calendarios
Agrega registros a `src/data/calendars.js` únicamente después de validar la publicación oficial. Cada periodo debe identificar estado, tipo de vehículo, terminación de placa, fechas, ámbito municipal si corresponde y fuente oficial. No reutilices fechas de 2026 como si fueran 2027.

## Importante
Este proyecto es un scaffold funcional de API, no una conexión a portales gubernamentales. El calendario 2027 puede no estar publicado todavía para algunas entidades. La ausencia de un registro produce `pending`, nunca una fecha inventada.
