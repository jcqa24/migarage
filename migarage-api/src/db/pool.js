// Un solo pool de MySQL / MariaDB para todo el servicio.
import mysql from 'mysql2/promise';

export function crearPool(config = {}) {
  const connectionUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;
  let parsed = {};
  if (connectionUrl) {
    const url = new URL(connectionUrl);
    parsed = {
      host: url.hostname,
      port: url.port ? Number(url.port) : 3306,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    };
  }
  return mysql.createPool({
    host: process.env.DB_HOST || process.env.MYSQLHOST || parsed.host || '127.0.0.1',
    port: Number(process.env.DB_PORT || process.env.MYSQLPORT || parsed.port || 3306),
    user: process.env.DB_USER || process.env.MYSQLUSER || parsed.user,
    password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || parsed.password,
    database: process.env.DB_NAME || process.env.MYSQLDATABASE || parsed.database || 'migarage',
    connectionLimit: Number(process.env.DB_POOL || 10),
    dateStrings: true, // DATE/DATETIME llegan como texto, sin conversiones de zona horaria
    timezone: 'Z', // los DATETIME que escribimos desde JS van en UTC
    ...config,
  });
}
