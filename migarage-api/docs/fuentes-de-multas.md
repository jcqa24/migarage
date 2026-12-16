# Fuentes de multas

Reglas para agregar o mantener una fuente de multas. Recoge lo que se había documentado en las APIs separadas de Morelos y del Estado de México antes de unificarlas en `migarage-api`.

## Estado actual

| Estado | Fuente | Tipo | Notas |
|---|---|---|---|
| CDMX (`CMX`) | Portal de adeudos de la SAF | `interactiva` | La persona teclea el CAPTCHA. Muestras reales del portal en `test/multas/muestras/`. |
| Morelos (`MOR`) | Registro estatal importado desde CSV | `registro` | `POST /v1/multas/admin/importaciones?estado=MOR` (ver README). |
| Estado de México (`MEX`) | — | no soportado | Portal de consulta: https://infracciones.edomex.gob.mx/. No se encontró una fuente de datos autorizada. |

## Antes de implementar una fuente nueva

Un formulario web no demuestra que exista una API pública ni que esté autorizada la automatización de consultas. Completa esta ficha primero:

- Autoridad responsable:
- Nombre del conjunto o servicio:
- URL oficial:
- Formato:
- Fecha de publicación o actualización:
- Cobertura temporal:
- Cobertura territorial (estatal y municipal, por separado):
- Campos disponibles:
- ¿Incluye placa?:
- Licencia o condiciones de reutilización:
- Método de acceso autorizado:
- Limitaciones conocidas:

Fuera de alcance: automatizar CAPTCHA u otros controles de acceso, configurar endpoints privados y consultar placas de terceros sin base legal.

## Cobertura

- No asumas que los registros de la autoridad estatal incluyen todas las infracciones de los municipios.
- En un registro estatal se guarda todo lo que contenga la fuente autorizada, aunque la autoridad emisora sea municipal (`autoridad_tipo`). No se agregan multas que solo existan en sistemas municipales fuera de esa fuente.
- La API solo afirma "sin multas" con `cobertura: "completa"`. En Morelos, eso ocurre tras una importación sin filas rechazadas: importa solo el padrón completo.

## Registro de Morelos (CSV)

- El archivo debe venir de una exportación oficial o de un intercambio autorizado. La API no obtiene datos del portal por sí misma.
- No uses datos personales ni registros reales sin autorización y base legal. Para pruebas, usa registros ficticios como el ejemplo del README.
- Usa `external_id` o `folio` como identificador estable: sin él, la misma multa se duplicaría en cada importación. Si el sistema fuente no lo da, acuerda una estrategia de deduplicación antes de producción.
