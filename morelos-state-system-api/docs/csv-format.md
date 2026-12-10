# Formato CSV esperado por el importador

El archivo debe proceder de una exportación oficial o de un mecanismo de intercambio autorizado. El importador no obtiene datos del portal por sí mismo.

Encabezados obligatorios:
- `plate`
- `description`

Encabezados opcionales:
- `external_id` (recomendado; identificador único de la fuente)
- `folio`
- `amount_mxn`
- `occurred_at` (formato recomendado: `YYYY-MM-DD HH:MM:SS`)
- `status`
- `issuing_authority_type` (`state`, `municipal`, `federal`, `unknown`)
- `issuing_authority_name`
- `municipality`

Ejemplo ficticio para pruebas de formato (NO son multas reales):
```csv
external_id,folio,plate,description,amount_mxn,occurred_at,status,issuing_authority_type,issuing_authority_name,municipality
DEMO-001,FOL-DEMO-001,ABC123,Registro ficticio de prueba,250.00,2026-01-15 10:30:00,pending,municipal,Autoridad de ejemplo,Cuernavaca
```

No usar datos personales ni registros reales sin autorización y base legal. Si el sistema fuente no proporciona `external_id`, acordar una estrategia estable de deduplicación antes de producción.
