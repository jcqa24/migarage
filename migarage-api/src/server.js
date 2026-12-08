import { crearApp } from './app.js';
import { crearPool } from './db/pool.js';
import { crearRepoMysql } from './modulos/circula/repo-mysql.js';
import { crearFuenteContingencia } from './modulos/circula/contingencias/fuente.js';
import { iniciarMonitor } from './modulos/circula/contingencias/monitor.js';
import { crearRepoMultasMysql } from './modulos/multas/repo-mysql.js';

const pool = crearPool();
const fuenteContingencia = crearFuenteContingencia();
const port = Number(process.env.PORT || 3006);
const repoCircula = crearRepoMysql({ pool });

const app = crearApp({
  circula: { repo: repoCircula, fuenteContingencia },
  multas: { repo: crearRepoMultasMysql({ pool }) },
  saludBd: () => pool.query('SELECT 1'),
});

const server = app.listen(port, () => console.log(`API de Migarage escuchando en :${port}`));
const monitor = iniciarMonitor({ fuente: fuenteContingencia, repo: repoCircula });

for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => {
    monitor.detener();
    server.close(() => pool.end().finally(() => process.exit(0)));
  });
}
