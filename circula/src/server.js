import { crearApp } from './app.js';
import { crearRepoMysql } from './repos/mysql.js';
import { crearFuenteContingencia } from './contingencias/fuente.js';
import { iniciarMonitor } from './contingencias/monitor.js';

const repo = crearRepoMysql();
const fuenteContingencia = crearFuenteContingencia();
const port = Number(process.env.PORT || 3006);

const server = crearApp({ repo, fuenteContingencia }).listen(port, () => console.log(`API de circulación escuchando en :${port}`));
const monitor = iniciarMonitor({ fuente: fuenteContingencia, repo });

for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => {
    monitor.detener();
    server.close(() => repo.cerrar().finally(() => process.exit(0)));
  });
}
