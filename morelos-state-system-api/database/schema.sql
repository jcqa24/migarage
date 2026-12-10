CREATE DATABASE IF NOT EXISTS morelos_infractions
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE morelos_infractions;

CREATE TABLE IF NOT EXISTS sources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_key VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  registry_scope ENUM('state') NOT NULL DEFAULT 'state',
  status ENUM('not_configured','available','partial','unavailable','error') NOT NULL DEFAULT 'not_configured',
  last_successful_sync DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS infractions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_id BIGINT UNSIGNED NOT NULL,
  external_id VARCHAR(150) NULL,
  folio VARCHAR(100) NULL,
  plate_normalized VARCHAR(12) NOT NULL,
  description TEXT NOT NULL,
  amount_mxn DECIMAL(12,2) NULL,
  occurred_at DATETIME NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'unknown',
  registry_scope ENUM('state') NOT NULL DEFAULT 'state',
  issuing_authority_type ENUM('state','municipal','federal','unknown') NOT NULL DEFAULT 'unknown',
  issuing_authority_name VARCHAR(180) NULL,
  municipality VARCHAR(120) NULL,
  source_updated_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_infractions_source FOREIGN KEY (source_id) REFERENCES sources(id),
  UNIQUE KEY uq_source_external (source_id, external_id),
  INDEX idx_plate_date (plate_normalized, occurred_at),
  INDEX idx_authority_municipality (issuing_authority_type, municipality)
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_id BIGINT UNSIGNED NOT NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  status ENUM('running','success','partial','failed') NOT NULL,
  rows_read INT UNSIGNED NOT NULL DEFAULT 0,
  rows_inserted INT UNSIGNED NOT NULL DEFAULT 0,
  rows_rejected INT UNSIGNED NOT NULL DEFAULT 0,
  error_summary TEXT NULL,
  CONSTRAINT fk_sync_source FOREIGN KEY (source_id) REFERENCES sources(id)
);

INSERT IGNORE INTO sources (source_key, name, registry_scope, status)
VALUES ('morelos-state-system', 'Sistema estatal de infracciones de Morelos', 'state', 'not_configured');
