-- ============================================================================
--  VEHÍCULOS DE CLIENTES, SUS MULTAS Y CONSULTAS REPUVE  (DOWN)
--  Fecha: 2026-12-22
--  Deshace: 2026_12_22_crear_tablas_vehiculos_clientes_up.sql
--
--  Base: la del aplicativo (en pruebas, grupogevhe_aplicativo_test), no la del CRM.
--
--  Borra las cinco tablas (multas y boletas antes que clientes_vehiculos por la llave foránea) CON TODOS SUS DATOS:
--  las placas registradas no se recuperan. Respaldar antes si ya hay clientes.
--  Es seguro correrlo más de una vez.
-- ============================================================================

DROP TABLE IF EXISTS notificaciones_enviadas;
DROP TABLE IF EXISTS verificacion_boletas;
DROP TABLE IF EXISTS multas;
DROP TABLE IF EXISTS clientes_vehiculos;
DROP TABLE IF EXISTS repuve_consultas;
