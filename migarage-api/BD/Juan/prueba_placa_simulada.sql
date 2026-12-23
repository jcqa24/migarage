-- ============================================================================
--  PLACA SIMULADA (solo bases de prueba; NO correr en producción)
--
--  Inserta TEST001 con datos inventados: 2 multas en CDMX, sin adeudo de tenencia y sin reporte REPUVE.
--  No termina en _up.sql a propósito: así "npm run db:up" nunca la mete en un despliegue.
--  Es seguro correrlo más de una vez (la borra y la vuelve a crear).
--  Para quitarla:  DELETE FROM clientes_vehiculos WHERE placa = 'TEST001';   -- sus multas se borran solas
-- ============================================================================

SET NAMES utf8mb4;
SET @cliente = '1';  -- ent_contribuyente.id dueño de la placa: cambia por el del usuario con el que entras a la app
SET @ahora = UTC_TIMESTAMP(3);
SET @ahora_iso = DATE_FORMAT(@ahora, '%Y-%m-%dT%H:%i:%s.000Z');

DELETE FROM clientes_vehiculos WHERE placa = 'TEST001';

INSERT INTO clientes_vehiculos
  (cliente_id, placa, tipo_vehiculo, estado_registro, holograma, dia_no_circula, no_circula,
   multas_cdmx_estado, multas_edomex_estado, multas_morelos_estado, multas_resumen,
   tenencia_estado, tenencia_consultada_en, repuve_estado, repuve, repuve_consultado_en, sincronizado_en)
VALUES
  (@cliente, 'TEST001', 'auto', 'CMX', '1', 'jueves',
   '{"dia":"jueves","sabados":"1.º y 3.º sábado del mes","descripcion":"Holograma 1, terminación 1: no circula los jueves ni 1.º y 3.º sábado del mes, de 05:00 a 22:00.","desde":"2026-12-22","hasta":"2027-01-20","fechas":[{"fecha":"2026-12-24","dia":"jueves"},{"fecha":"2026-12-31","dia":"jueves"},{"fecha":"2027-01-02","dia":"sábado"},{"fecha":"2027-01-07","dia":"jueves"},{"fecha":"2027-01-14","dia":"jueves"},{"fecha":"2027-01-16","dia":"sábado"}]}',
   'con_multas', 'sin_fuente', 'al_dia',
   JSON_OBJECT(
     'CMX', JSON_OBJECT('total', 2, 'montoTotal', 3394.20, 'cobertura', 'completa', 'mensajeCobertura', NULL, 'fuente', 'Datos simulados', 'consultadoEn', @ahora_iso),
     'MEX', JSON_OBJECT('total', 0, 'montoTotal', 0, 'cobertura', NULL, 'mensajeCobertura', 'Aún no hay una fuente para consultar multas de esta entidad.', 'fuente', NULL, 'consultadoEn', NULL),
     'MOR', JSON_OBJECT('total', 0, 'montoTotal', 0, 'cobertura', 'completa', 'mensajeCobertura', NULL, 'fuente', 'Datos simulados', 'consultadoEn', @ahora_iso)),
   'sin_adeudos', @ahora, 'sin_reporte',
   '{"vehiculo":{"marca":"Nissan","modelo":"Versa","anio":2020},"alertas":[],"mensaje":"Datos simulados"}', @ahora, @ahora);

SET @vehiculo = LAST_INSERT_ID();

INSERT INTO multas (vehiculo_id, entidad, folio, fecha, motivo, monto, estatus, autoridad, datos, consultado_en) VALUES
  (@vehiculo, 'CMX', 'SIM-0001', '10/11/2026', 'SIMULADA: Estacionarse en lugar prohibido', 2262.8, 'NO PAGADA', 'SSC CDMX', '{"folio":"SIM-0001","fecha":"10/11/2026","motivo":"SIMULADA: Estacionarse en lugar prohibido","monto":"$2,262.80","monto_numero":2262.8,"estatus":"NO PAGADA","autoridad":"SSC CDMX","autoridad_tipo":"desconocida","municipio":null}', @ahora),
  (@vehiculo, 'CMX', 'SIM-0002', '02/12/2026', 'SIMULADA: Exceso de velocidad', 1131.4, 'NO PAGADA', 'SSC CDMX', '{"folio":"SIM-0002","fecha":"02/12/2026","motivo":"SIMULADA: Exceso de velocidad","monto":"$1,131.40","monto_numero":1131.4,"estatus":"NO PAGADA","autoridad":"SSC CDMX","autoridad_tipo":"desconocida","municipio":null}', @ahora);
