// Un solo pool de MySQL / MariaDB para todo el servicio.
import mysql from 'mysql2/promise';

export function crearPool(config = {}) {
  return mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'migarage',
    connectionLimit: Number(process.env.DB_POOL || 10),
    dateStrings: true, // DATE/DATETIME llegan como texto, sin conversiones de zona horaria
    timezone: 'Z', // los DATETIME que escribimos desde JS van en UTC
    ...config,
  });
}
