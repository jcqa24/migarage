-- Crea las tablas de reglas del Hoy No Circula (reglas_*) y carga las reglas iniciales.
-- MySQL 8+ / MariaDB 10.5+. Idempotente: se puede ejecutar más de una vez.

-- La API las cachea 60 s; también se pueden editar con GET/PUT /v1/admin/reglas.

-- Parámetros generales: horario_inicio / horario_fin (HH:MM)
CREATE TABLE IF NOT EXISTS reglas_generales (
  clave VARCHAR(50)  NOT NULL PRIMARY KEY,
  valor VARCHAR(200) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Terminación de placa -> día entre semana en que no circula (1 = lunes … 5 = viernes)
CREATE TABLE IF NOT EXISTS reglas_terminaciones (
  terminacion TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  dia_semana  TINYINT UNSIGNED NOT NULL,
  engomado    VARCHAR(20)      NOT NULL,
  CONSTRAINT chk_term_digito CHECK (terminacion <= 9),
  CONSTRAINT chk_term_dia CHECK (dia_semana BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Comportamiento de cada holograma
--   restringe_entre_semana: aplica la restricción por terminación de lunes a viernes
--   exento_total:           circula siempre, incluso en contingencia
CREATE TABLE IF NOT EXISTS reglas_hologramas (
  holograma              ENUM('00','0','1','2','exento') NOT NULL PRIMARY KEY,
  restringe_entre_semana TINYINT(1) NOT NULL,
  exento_total           TINYINT(1) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Sábados en que NO circula: holograma + paridad de la terminación (par|impar|todas) + n.º de sábado del mes
CREATE TABLE IF NOT EXISTS reglas_sabados (
  holograma     ENUM('00','0','1','2','exento') NOT NULL,
  paridad       ENUM('par','impar','todas')     NOT NULL,
  numero_sabado TINYINT UNSIGNED                NOT NULL,
  PRIMARY KEY (holograma, paridad, numero_sabado),
  CONSTRAINT chk_sab_numero CHECK (numero_sabado BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Restricciones por defecto de cada fase de contingencia, por holograma:
--   todas        -> no circula ninguna terminación
--   paridad      -> no circulan las terminaciones par/impar que indique el comunicado
--   engomado_dia -> no circulan las terminaciones del engomado del día
-- Un holograma sin fila en una fase circula en esa fase.
CREATE TABLE IF NOT EXISTS reglas_contingencia (
  fase      ENUM('1','2')                         NOT NULL,
  holograma ENUM('00','0','1','2','exento')       NOT NULL,
  criterio  ENUM('todas','paridad','engomado_dia') NOT NULL,
  PRIMARY KEY (fase, holograma)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ===================== Reglas iniciales =====================
-- INSERT IGNORE: no pisa cambios ya hechos. VALIDAR las de contingencia contra el programa vigente de la CAMe.

INSERT IGNORE INTO reglas_generales (clave, valor) VALUES
  ('horario_inicio', '05:00'),
  ('horario_fin',    '22:00');

INSERT IGNORE INTO reglas_terminaciones (terminacion, dia_semana, engomado) VALUES
  (5, 1, 'amarillo'), (6, 1, 'amarillo'),
  (7, 2, 'rosa'),     (8, 2, 'rosa'),
  (3, 3, 'rojo'),     (4, 3, 'rojo'),
  (1, 4, 'verde'),    (2, 4, 'verde'),
  (9, 5, 'azul'),     (0, 5, 'azul');

INSERT IGNORE INTO reglas_hologramas (holograma, restringe_entre_semana, exento_total) VALUES
  ('00', 0, 0), ('0', 0, 0), ('1', 1, 0), ('2', 1, 0), ('exento', 0, 1);

INSERT IGNORE INTO reglas_sabados (holograma, paridad, numero_sabado) VALUES
  ('1', 'impar', 1), ('1', 'impar', 3),
  ('1', 'par',   2), ('1', 'par',   4),
  ('2', 'todas', 1), ('2', 'todas', 2), ('2', 'todas', 3), ('2', 'todas', 4), ('2', 'todas', 5);

INSERT IGNORE INTO reglas_contingencia (fase, holograma, criterio) VALUES
  ('1', '2', 'todas'), ('1', '1', 'paridad'), ('1', '0', 'engomado_dia'), ('1', '00', 'engomado_dia'),
  ('2', '2', 'todas'), ('2', '1', 'todas'),   ('2', '0', 'paridad'),      ('2', '00', 'paridad');
