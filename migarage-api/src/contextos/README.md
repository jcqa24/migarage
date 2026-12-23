# Contextos delimitados

Cada carpeta es un contexto de negocio con tres capas:

```
<contexto>/
  dominio/          entidades, objetos de valor y reglas puras. Sin Express, MySQL ni node:.
  aplicacion/       casos de uso y puertos (contratos en JSDoc que la infraestructura implementa).
  infraestructura/  adaptadores: http/ (Express), persistencia/ (MySQL, memoria), externos/ (portales, CSV).
```

| Contexto | Responsabilidad |
|---|---|
| `verificacion/` | Calendario de verificación vehicular |
| `circulacion/` | Hoy No Circula, contingencias, suspensiones y reglas |
| `multas/` | Multas por estado (CDMX portal SAF, Morelos registro importado de CSV) |
| `repuve/` | Consulta REPUVE (placa, NIV, NCI, folio) vía proveedor autorizado, con historial |
| `flota/` | Vehículos de los clientes, sincronización diaria y lectura desde la base |
| `notificaciones/` | Avisos push a los clientes (hoy, el diario de circulación) |
| `consulta-vehicular/` | Orquesta los demás contextos en una sola consulta |

Lo común a todos (`Placa`, `Holograma`, `EntidadFederativa`, `ErrorDominio`) vive en `../compartido/dominio/`.

Las dependencias solo apuntan hacia dentro (infraestructura → aplicación → dominio) y un contexto no importa a otro en `dominio/` ni `aplicacion/`. `test/arquitectura.test.js` lo comprueba.
