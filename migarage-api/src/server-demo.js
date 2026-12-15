// Demo local sin MySQL: los datos se conservan solo mientras este proceso está encendido.
process.env.DEMO_MODE = 'true';
process.env.SERVIR_FRONTEND = 'true';
await import('./server.js');
