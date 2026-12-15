import { crearApp } from './app.js';
import { crearPool } from './db/pool.js';
import { crearRepoMysql } from './modulos/circula/repo-mysql.js';
import { crearRepoMemoria } from './modulos/circula/repo-memoria.js';
import { crearFuenteContingencia } from './modulos/circula/contingencias/fuente.js';
import { iniciarMonitor } from './modulos/circula/contingencias/monitor.js';
import { crearRepoMultasMysql } from './modulos/multas/repo-mysql.js';
import { crearRepoMultasMemoria } from './modulos/multas/repo-memoria.js';

const demoMode = process.env.DEMO_MODE === 'true';
const pool = demoMode ? null : crearPool();
const fuenteContingencia = crearFuenteContingencia();
const port = Number(process.env.PORT || 3006);
const repoCircula = demoMode ? crearRepoMemoria() : crearRepoMysql({ pool });

const app = crearApp({
  circula: { repo: repoCircula, fuenteContingencia },
  multas: { repo: demoMode ? crearRepoMultasMemoria() : crearRepoMultasMysql({ pool }) },
  saludBd: () => demoMode ? Promise.resolve() : pool.query('SELECT 1'),
});

const server = app.listen(port, () => console.log(`API de Migarage escuchando en :${port}${demoMode ? ' (DEMO en memoria)' : ''}`));
const monitor = iniciarMonitor({ fuente: fuenteContingencia, repo: repoCircula });

for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => {
    monitor.detener();
    server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
  });
}
