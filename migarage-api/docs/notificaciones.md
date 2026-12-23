# Notificaciones push

El contexto `notificaciones` manda avisos a los teléfonos de los clientes por Firebase (FCM), directo a `sigevApp`.

## Aviso diario de circulación

Todos los días a las **6:00** de CDMX (`NOTIFICACION_CIRCULACION_HORA`), cada cliente con autos en `clientes_vehiculos` recibe **un solo aviso** que los incluye a todos:

> 🚫 **Hoy no circula ABC1234**
> Miércoles 23 de diciembre: ABC1234 no circula de 05:00 a 22:00. ABC1235 sí circula.

- Toma en cuenta las contingencias y suspensiones registradas a esa hora. Una contingencia declarada después no genera otro aviso.
- Las motos no se incluyen. Un auto que no se pudo evaluar se omite.
- `notificaciones_enviadas` evita repetir el aviso del día, aunque se reinicie la API o haya varias réplicas. Si no llegó a ningún teléfono, se puede reintentar.
- Si la API estaba apagada a esa hora, lo manda al arrancar solo si no han pasado más de 3 horas.

Los teléfonos salen de `ent_token_notificaciones_contribuyente`, que llena SIGEV cuando la app llama `setTokenNotification`. Aquí solo se lee.

No se usa `soporte.grupogevhe.com/api/mandarNotificaciones` porque pide una clave de trámite y estos avisos son por placa. Por eso tampoco aparecen en la bandeja de notificaciones de la app (`ent_notificaciones_historico`).

## Activarlo

**Está apagado por defecto**: la base de pruebas tiene teléfonos reales.

```
PUSH_NOTIFICACIONES_ACTIVAS=true
FIREBASE_CREDENTIALS=C:/ruta/fuera/del/repo/cuenta.json
```

El JSON se descarga en la consola de Firebase, proyecto `sigevapp-c2b92` → Configuración → Cuentas de servicio → Generar nueva clave privada. Debe ser de ese proyecto: los teléfonos no aceptan avisos de otro.

## API (`X-Admin-Key`)

- `GET /v1/notificaciones/admin/circulacion[?cliente_id=]`: vista previa de hoy. No envía nada y funciona con el push apagado.
- `POST /v1/notificaciones/admin/circulacion`: envía ahora. `{ "cliente_id": 1 }` para uno solo o `{ "todos": true }`. Con el push apagado responde `409 PUSH_DESACTIVADO`.
