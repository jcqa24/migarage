-- Crea las tablas base de la API de circulación: vehiculos, contingencias, suspensiones.
-- MySQL 8+ / MariaDB 10.5+. Idempotente: se puede ejecutar más de una vez.

CREATE TABLE IF NOT EXISTS vehiculos (
  placa          VARCHAR(10)  NOT NULL PRIMARY KEY,
  holograma      ENUM('00','0','1','2','exento') NOT NULL,
  discapacidad   TINYINT(1)   NOT NULL DEFAULT 0,
  actualizado_en TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Una contingencia por fecha. `restricciones` es un arreglo JSON de
-- { "hologramas": ["1"], "terminaciones": [1,3,5,7,9] } (sin terminaciones = todas).
CREATE TABLE IF NOT EXISTS contingencias (
  fecha          DATE         NOT NULL PRIMARY KEY,
  fase           ENUM('1','2') NOT NULL,
  restricciones  JSON         NOT NULL,
  fuente         ENUM('manual','automatica') NOT NULL DEFAULT 'manual',
  notas          VARCHAR(500) NULL,
  actualizado_en TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Días en que la autoridad suspende el Hoy No Circula ordinario (p. ej. algunos festivos).
-- No anula una contingencia registrada para el mismo día.
CREATE TABLE IF NOT EXISTS suspensiones (
  fecha  DATE         NOT NULL PRIMARY KEY,
  motivo VARCHAR(200) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
