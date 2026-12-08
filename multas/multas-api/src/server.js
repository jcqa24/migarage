import { crearApp } from './app.js';

const port = Number(process.env.PORT || 3005);
crearApp().listen(port, () => console.log(`API de multas escuchando en :${port}`));
