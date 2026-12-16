-- Registro importado de multas por estado (contexto multas). Primera fuente: Morelos (CSV oficial).
-- También unifica la clave de estado del historial a ISO 3166-2:MX ('cdmx' -> 'CMX').

UPDATE multas_consultas SET estado = 'CMX' WHERE estado = 'cdmx';

CREATE TABLE IF NOT EXISTS multas_fuentes_registro (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  entidad               CHAR(3)      NOT NULL,          -- clave ISO, p. ej. 'MOR'
  nombre                VARCHAR(180) NOT NULL,
  estado                ENUM('sin_configurar','disponible','parcial','error') NOT NULL DEFAULT 'sin_configurar',
  ultima_sincronizacion DATETIME     NULL,              -- UTC
  UNIQUE KEY uq_multas_fuentes_registro_entidad (entidad)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS multas_registro (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  fuente_id      INT UNSIGNED    NOT NULL,
  id_externo     VARCHAR(150)    NOT NULL,              -- external_id de la fuente, o 'folio:<folio>'
  folio          VARCHAR(100)    NULL,
  placa          VARCHAR(10)     NOT NULL,
  motivo         TEXT            NOT NULL,
  monto          DECIMAL(12,2)   NULL,
  fecha          DATETIME        NULL,
  estatus        VARCHAR(40)     NOT NULL DEFAULT 'desconocido',
  autoridad_tipo ENUM('estatal','municipal','federal','desconocida') NOT NULL DEFAULT 'desconocida',
  autoridad      VARCHAR(180)    NULL,
  municipio      VARCHAR(120)    NULL,
  actualizado_en DATETIME        NOT NULL,              -- UTC
  UNIQUE KEY uq_multas_registro_externo (fuente_id, id_externo),
  KEY ix_multas_registro_placa (fuente_id, placa, fecha),
  CONSTRAINT fk_multas_registro_fuente FOREIGN KEY (fuente_id) REFERENCES multas_fuentes_registro (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS multas_importaciones (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  fuente_id    INT UNSIGNED    NOT NULL,
  iniciada_en  DATETIME(3)     NOT NULL,                -- UTC
  terminada_en DATETIME(3)     NULL,
  estatus      ENUM('en_curso','exito','parcial','fallida') NOT NULL,
  leidas       INT UNSIGNED    NOT NULL DEFAULT 0,
  insertadas   INT UNSIGNED    NOT NULL DEFAULT 0,
  rechazadas   INT UNSIGNED    NOT NULL DEFAULT 0,
  errores      JSON            NULL,                    -- primeras filas rechazadas y su motivo
  CONSTRAINT fk_multas_importaciones_fuente FOREIGN KEY (fuente_id) REFERENCES multas_fuentes_registro (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO multas_fuentes_registro (entidad, nombre) VALUES ('MOR', 'Sistema estatal de infracciones de Morelos');
