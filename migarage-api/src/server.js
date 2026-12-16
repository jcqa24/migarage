import { crearApp } from './app.js';
import { crearPool } from './db/pool.js';
import { crearModuloCirculacion } from './contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMysql } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMysql.js';
import { crearRepositorioCirculacionMemoria } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearFuenteContingencia } from './contextos/circulacion/infraestructura/externos/FuenteContingenciaHttp.js';
import { iniciarMonitor } from './contextos/circulacion/infraestructura/monitor-contingencias.js';
import { crearRepoMultasMysql } from './modulos/multas/repo-mysql.js';
import { crearRepoMultasMemoria } from './modulos/multas/repo-memoria.js';

const demoMode = process.env.DEMO_MODE === 'true';
const pool = demoMode ? null : crearPool();
const port = Number(process.env.PORT || 3006);

const circulacion = crearModuloCirculacion({
  repositorio: demoMode ? crearRepositorioCirculacionMemoria() : crearRepositorioCirculacionMysql({ pool }),
  fuenteContingencia: crearFuenteContingencia(),
});

const app = crearApp({
  circulacion,
  multas: { repo: demoMode ? crearRepoMultasMemoria() : crearRepoMultasMysql({ pool }) },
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
