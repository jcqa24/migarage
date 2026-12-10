# Morelos State System API

API para consultar infracciones que estén registradas en el sistema estatal de Morelos, sin filtrar por la autoridad emisora. Por tanto, se pueden almacenar registros estatales o municipales si efectivamente forman parte del conjunto de datos estatal y su uso está autorizado.

## Alcance
- Fuente de registro: sistema estatal de Morelos.
- Autoridad emisora: estatal, municipal o desconocida, según el dato fuente.
- No se incluyen registros obtenidos de sistemas municipales independientes que no formen parte de la fuente estatal.
- No se incluyen refrendo, tenencia ni derechos vehiculares como infracciones.

## Importante
El proyecto no está conectado al sistema gubernamental ni contiene multas reales. Incluye:
- API Fastify y Swagger.
- Esquema MySQL con separación entre sistema de registro y autoridad emisora.
- Importador CSV para archivos oficiales/autorizados.
- Normalización y deduplicación por fuente + identificador externo.
- Estados de cobertura para evitar presentar una consulta incompleta como "sin multas".

No automatizar ni evadir CAPTCHA, Llave MX, autenticación o controles de acceso. Un portal ciudadano no equivale a una API pública.

## Requisitos
Node.js 22+, MySQL 8 y npm 10+.

## Instalación
```bash
npm install
```
Copia `.env.example` a `.env` y configura las credenciales de MySQL. En PowerShell:
```powershell
Copy-Item .env.example .env
```

Crea la base:
```bash
mysql -u root -p < database/schema.sql
```

Inicia la API:
```bash
npm run dev
```

Swagger: http://localhost:3000/docs

## Endpoint
`GET /api/v1/infractions/{plate}`

Ejemplo:
```bash
curl http://localhost:3000/api/v1/infractions/ABC123
```

## Importación de CSV autorizado
1. Coloca el archivo en `data/incoming/infractions.csv`.
2. Usa los encabezados descritos en `docs/csv-format.md`.
3. Ejecuta:
```bash
npm run import:csv
```
El importador requiere que el archivo proceda de una entrega oficial o de un mecanismo cuyo uso haya sido autorizado. No descarga datos ni accede al portal estatal.

## Siguiente trabajo
Confirmar con la autoridad cuál es el sistema estatal vigente, solicitar un mecanismo autorizado de intercambio/exportación y adaptar el mapeo CSV/API al formato real recibido.
