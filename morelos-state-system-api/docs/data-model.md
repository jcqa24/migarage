# Modelo de datos

- `sources`: identifica el sistema del que proviene la información.
- `infractions.registry_scope`: identifica el ámbito del repositorio consultado (en este producto, `state`).
- `infractions.issuing_authority_type`: autoridad que emitió la infracción (`state`, `municipal`, `federal`, `unknown`).
- `issuing_authority_name` y `municipality`: atributos informativos de la infracción.
- `sync_runs`: historial de importaciones.

Regla: se captura cualquier registro contenido en la fuente estatal autorizada, aunque la autoridad emisora sea municipal. No se agregan multas municipales que solo existan en sistemas independientes fuera de esa fuente.
