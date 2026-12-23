import { crearApp } from './app.js';
import { crearContextos } from './composicion.js';
import { crearPool } from './compartido/infraestructura/mysql/pool.js';
import { iniciarMonitor } from './contextos/circulacion/infraestructura/monitor-contingencias.js';
import { iniciarSincronizadorDiario } from './contextos/flota/infraestructura/sincronizador-diario.js';
import { iniciarAvisoDiario } from './contextos/notificaciones/infraestructura/programador-diario.js';

const demoMode = process.env.DEMO_MODE === 'true';
const pool = demoMode ? null : crearPool();
const port = Number(process.env.PORT || 3006);

const contextos = crearContextos({ pool });
const app = crearApp({
  contextos,
  saludBd: () => (pool ? pool.query('SELECT 1') : Promise.resolve()),
});

const server = app.listen(port, () => console.log(`API de Migarage escuchando en :${port}${demoMode ? ' (DEMO en memoria)' : ''}`));
const monitor = iniciarMonitor({ casos: contextos.circulacion.casos });
const sincronizadorFlota = iniciarSincronizadorDiario({ casos: contextos.flota.casos });
const avisoDiario = iniciarAvisoDiario({ casos: contextos.notificaciones.casos });

for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => {
    monitor.detener();
    sincronizadorFlota.detener();
    avisoDiario.detener();
    server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
  });
}
