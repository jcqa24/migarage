DROP TABLE IF EXISTS multas_importaciones;
DROP TABLE IF EXISTS multas_registro;
DROP TABLE IF EXISTS multas_fuentes_registro;

UPDATE multas_consultas SET estado = 'cdmx' WHERE estado = 'CMX';
