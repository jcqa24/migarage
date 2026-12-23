-- ============================================================================
--  VEHÍCULOS DE CLIENTES, SUS MULTAS Y CONSULTAS REPUVE  (UP)
--  Fecha: 2026-12-22
--  Deshace: 2026_12_22_crear_tablas_vehiculos_clientes_down.sql
--
--  Base: la del aplicativo (en pruebas, grupogevhe_aplicativo_test), no la del CRM.
--
--  1) Crea clientes_vehiculos: las placas de cada cliente, si es auto o moto, qué día no circula
--     y su estado de multas (CDMX, Edomex, Morelos), tenencia y REPUVE.
--  2) Crea multas: el detalle, una fila por multa de cada vehículo.
--  3) Crea repuve_consultas: el historial de consultas al proveedor REPUVE.
--  4) Crea verificacion_boletas: la boleta que sube el cliente. Sin boleta del semestre, el auto está "no verificado".
--  5) Crea notificaciones_enviadas: los avisos push que ya salieron, para no repetirlos.
--
--  migarage-api las actualiza todos los días a la 1:00 (hora de CDMX) y responde a la app desde ellas:
--  no cambiar nombres de tablas ni columnas sin cambiar también la API.
--  Las fechas DATETIME van en UTC. Requiere MySQL 8.0.13 o posterior.
--  Es seguro correrlo más de una vez.
-- ============================================================================

SET NAMES utf8mb4; -- "miércoles" lleva acento: evita que se guarde mal si el cliente usa otra codificación

CREATE TABLE IF NOT EXISTS clientes_vehiculos (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cliente_id             VARCHAR(120)    NOT NULL,             -- ent_contribuyente.id (sub del JWT de la app)
  placa                  VARCHAR(8)      NOT NULL,             -- normalizada: mayúsculas, sin espacios ni guiones
  tipo_vehiculo          ENUM('auto','moto') NOT NULL,
  estado_registro        CHAR(3)         NOT NULL,             -- clave ISO del estado que emitió la placa
  holograma              ENUM('00','0','1','2','exento') NULL, -- NULL en motos
  discapacidad           BOOLEAN         NOT NULL DEFAULT FALSE,

  -- Hoy No Circula (solo autos)
  dia_no_circula         ENUM('lunes','martes','miércoles','jueves','viernes') NULL, -- NULL: circula entre semana, o es moto
  no_circula             JSON            NULL,                 -- regla en texto, sábados y fechas de los próximos 30 días

  -- 'pendiente': aún no hay un dato confirmado. 'sin_fuente': no existe de dónde consultarlo.
  -- 'no_disponible': la fuente respondió, pero no permite afirmar que no hay multas.
  multas_cdmx_estado     ENUM('pendiente','al_dia','con_multas','no_disponible','sin_fuente') NOT NULL DEFAULT 'pendiente',
  multas_edomex_estado   ENUM('pendiente','al_dia','con_multas','no_disponible','sin_fuente') NOT NULL DEFAULT 'pendiente',
  multas_morelos_estado  ENUM('pendiente','al_dia','con_multas','no_disponible','sin_fuente') NOT NULL DEFAULT 'pendiente',
  multas_resumen         JSON            NULL,                 -- por entidad: total, monto, cobertura, fuente y fecha del dato

  tenencia_estado        ENUM('pendiente','sin_adeudos','con_adeudos','no_localizada','desconocido') NOT NULL DEFAULT 'pendiente',
  tenencia_consultada_en DATETIME(3)     NULL,

  repuve_estado          ENUM('pendiente','sin_reporte','con_reporte','no_encontrado','sin_fuente') NOT NULL DEFAULT 'pendiente',
  repuve                 JSON            NULL,                 -- vehículo, alertas y mensaje del proveedor
  repuve_consultado_en   DATETIME(3)     NULL,

  sincronizado_en        DATETIME(3)     NULL,                 -- último intento, haya salido completo o no
  errores_sincronizacion JSON            NULL,                 -- por fuente, lo que falló en el último intento
  creado_en              DATETIME(3)     NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  actualizado_en         DATETIME(3)     NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  UNIQUE KEY uq_clientes_vehiculos (cliente_id, placa),
  KEY ix_clientes_vehiculos_placa (placa),
  KEY ix_clientes_vehiculos_sincronizado (sincronizado_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Multas vigentes de cada vehículo según la última consulta confirmada de cada entidad.
CREATE TABLE IF NOT EXISTS multas (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  vehiculo_id    BIGINT UNSIGNED NOT NULL,
  entidad        CHAR(3)         NOT NULL,             -- CMX, MEX, MOR
  folio          VARCHAR(100)    NULL,
  fecha          VARCHAR(20)     NULL,                 -- tal como la publica la fuente (p. ej. 12/09/2026)
  motivo         TEXT            NULL,
  monto          DECIMAL(12,2)   NULL,
  estatus        VARCHAR(40)     NULL,
  autoridad      VARCHAR(180)    NULL,
  datos          JSON            NOT NULL,             -- la multa completa, como la entrega la API
  consultado_en  DATETIME(3)     NOT NULL,
  KEY ix_multas_vehiculo (vehiculo_id, entidad),
  KEY ix_multas_folio (folio),
  CONSTRAINT fk_multas_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES clientes_vehiculos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Historial de consultas REPUVE (contexto repuve). Se guarda cada consulta, también las fallidas,
-- para auditoría y para controlar el costo por consulta del proveedor autorizado.

CREATE TABLE IF NOT EXISTS repuve_consultas (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tipo_busqueda      ENUM('placa','niv','nci','folio') NOT NULL,
  valor              VARCHAR(20)     NOT NULL,             -- normalizado: mayúsculas, sin espacios
  estatus            ENUM('en_proceso','completada','no_encontrado','fallida') NOT NULL DEFAULT 'en_proceso',
  proveedor          VARCHAR(100)    NULL,
  usuario            VARCHAR(120)    NOT NULL,             -- sub del JWT de quien consultó
  vehiculo           JSON            NULL,
  alertas            JSON            NULL,                 -- reportes (p. ej. robo) devueltos por el proveedor
  mensaje            VARCHAR(500)    NULL,
  error              VARCHAR(500)    NULL,                 -- motivo cuando estatus = 'fallida'
  respuesta_original JSON            NULL,                 -- solo auditoría; la API no la expone
  consultado_en      DATETIME(3)     NOT NULL,             -- UTC
  actualizado_en     DATETIME(3)     NOT NULL,             -- UTC
  KEY ix_repuve_consultas_valor (tipo_busqueda, valor, consultado_en),
  KEY ix_repuve_consultas_fecha (consultado_en),
  KEY ix_repuve_consultas_estatus (estatus)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Boleta de verificación que sube el cliente: una por vehículo y semestre.
CREATE TABLE IF NOT EXISTS verificacion_boletas (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  vehiculo_id  BIGINT UNSIGNED NOT NULL,
  semestre     CHAR(6)         NOT NULL,             -- 2026-2 = julio a diciembre de 2026
  mime         VARCHAR(40)     NOT NULL,             -- image/jpeg, image/png o application/pdf
  contenido    MEDIUMBLOB      NOT NULL,             -- el archivo (la API acepta hasta 5 MB)
  subida_en    DATETIME(3)     NOT NULL,
  UNIQUE KEY uq_verificacion_boletas (vehiculo_id, semestre),
  CONSTRAINT fk_verificacion_boletas_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES clientes_vehiculos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Avisos push ya enviados: uno por cliente, tipo y día. La llave evita mandar dos veces el mismo aviso.
CREATE TABLE IF NOT EXISTS notificaciones_enviadas (
  cliente_id  VARCHAR(120)  NOT NULL,             -- ent_contribuyente.id
  tipo        VARCHAR(40)   NOT NULL,             -- circulacion_diaria
  fecha       DATE          NOT NULL,             -- día de CDMX al que se refiere
  titulo      VARCHAR(255)  NOT NULL,
  cuerpo      TEXT          NOT NULL,
  enviado_en  DATETIME(3)   NOT NULL,             -- UTC
  PRIMARY KEY (cliente_id, tipo, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
