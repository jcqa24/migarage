-- Resultados de consultas de multas por placa (módulo multas).
CREATE TABLE IF NOT EXISTS multas_consultas (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  estado        VARCHAR(10)   NOT NULL,           -- 'cdmx', ...
  placa         VARCHAR(10)   NOT NULL,
  usuario       VARCHAR(120)  NOT NULL,           -- 'u:<sub del JWT>' (auditoría)
  fuente        VARCHAR(100)  NULL,
  total_multas  INT           NOT NULL DEFAULT 0,
  monto_total   DECIMAL(12,2) NOT NULL DEFAULT 0,
  resultado     JSON          NOT NULL,           -- respuesta completa entregada a la app
  consultado_en DATETIME(3)   NOT NULL,           -- UTC
  KEY ix_multas_consultas_placa (estado, placa, consultado_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS multas_detalle (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  consulta_id BIGINT UNSIGNED NOT NULL,
  folio       VARCHAR(40)   NULL,
  fecha       VARCHAR(20)   NULL,                 -- tal como la publica el portal
  motivo      VARCHAR(500)  NULL,
  monto       DECIMAL(12,2) NULL,
  estatus     VARCHAR(40)   NULL,
  KEY ix_multas_detalle_folio (folio),
  CONSTRAINT fk_multas_detalle_consulta FOREIGN KEY (consulta_id) REFERENCES multas_consultas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
