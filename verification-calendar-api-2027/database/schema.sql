CREATE DATABASE IF NOT EXISTS verification_calendar
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE verification_calendar;

CREATE TABLE states (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code CHAR(3) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL
);

CREATE TABLE verification_programs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id BIGINT UNSIGNED NOT NULL,
  municipality VARCHAR(120) NULL,
  program_type ENUM('mandatory','voluntary','limited','not_applicable','unknown') NOT NULL DEFAULT 'unknown',
  vehicle_type ENUM('private','public_transport','cargo') NOT NULL,
  active_from DATE NULL,
  active_to DATE NULL,
  legal_reference VARCHAR(500) NULL,
  source_id BIGINT UNSIGNED NULL,
  verified_at DATE NULL,
  FOREIGN KEY (state_id) REFERENCES states(id),
  INDEX idx_program_scope (state_id, municipality, vehicle_type)
);

CREATE TABLE verification_calendars (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  program_id BIGINT UNSIGNED NOT NULL,
  calendar_year SMALLINT UNSIGNED NOT NULL,
  semester TINYINT UNSIGNED NULL,
  plate_ending CHAR(1) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  publication_date DATE NULL,
  source_id BIGINT UNSIGNED NOT NULL,
  status ENUM('published','pending','estimated','unavailable') NOT NULL DEFAULT 'pending',
  FOREIGN KEY (program_id) REFERENCES verification_programs(id),
  INDEX idx_calendar_lookup (program_id, calendar_year, plate_ending)
);

CREATE TABLE official_sources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id BIGINT UNSIGNED NOT NULL,
  authority VARCHAR(180) NOT NULL,
  title VARCHAR(300) NOT NULL,
  url VARCHAR(1000) NOT NULL,
  published_at DATE NULL,
  checked_at DATETIME NULL,
  source_type ENUM('official_gazette','government_portal','official_document') NOT NULL,
  FOREIGN KEY (state_id) REFERENCES states(id)
);
