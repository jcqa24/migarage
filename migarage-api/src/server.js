import { crearApp } from './app.js';
import { crearPool } from './db/pool.js';
import { crearModuloCirculacion } from './contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMysql } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMysql.js';
import { crearRepositorioCirculacionMemoria } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearFuenteContingencia } from './contextos/circulacion/infraestructura/externos/FuenteContingenciaHttp.js';
import { iniciarMonitor } from './contextos/circulacion/infraestructura/monitor-contingencias.js';
import { crearModuloMultas } from './contextos/multas/infraestructura/modulo.js';
import { crearRepositorioConsultasMysql } from './contextos/multas/infraestructura/persistencia/RepositorioConsultasMysql.js';
import { crearRepositorioConsultasMemoria } from './contextos/multas/infraestructura/persistencia/RepositorioConsultasMemoria.js';
import { crearRegistroMultasMysql } from './contextos/multas/infraestructura/persistencia/RegistroMultasMysql.js';
import { crearRegistroMultasMemoria } from './contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';

const demoMode = process.env.DEMO_MODE === 'true';
const pool = demoMode ? null : crearPool();
const port = Number(process.env.PORT || 3006);

const circulacion = crearModuloCirculacion({
  repositorio: demoMode ? crearRepositorioCirculacionMemoria() : crearRepositorioCirculacionMysql({ pool }),
  fuenteContingencia: crearFuenteContingencia(),
});

const multas = crearModuloMultas({
  repositorioConsultas: demoMode ? crearRepositorioConsultasMemoria() : crearRepositorioConsultasMysql({ pool }),
  registro: demoMode ? crearRegistroMultasMemoria() : crearRegistroMultasMysql({ pool }),
});

const app = crearApp({
  circulacion,
  multas,
  saludBd: () => demoMode ? Promise.resolve() : pool.query('SELECT 1'),
});

const server = app.listen(port, () => console.log(`API de Migarage escuchando en :${port}${demoMode ? ' (DEMO en memoria)' : ''}`));
const monitor = iniciarMonitor({ casos: circulacion.casos });

for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => {
    monitor.detener();
    server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
  });
}
