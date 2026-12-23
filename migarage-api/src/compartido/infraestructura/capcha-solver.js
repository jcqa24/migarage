import { createWorker } from 'tesseract.js';

function dataUriABuffer(dataUri) {
  // Separa la cabecera (ej. "data:image/png;base64") del contenido
  const commaIndex = dataUri.indexOf(',');
  if (commaIndex === -1) {
    throw new Error('Data URI no válido: falta la coma separadora');
  }

  const header = dataUri.slice(0, commaIndex);
  const payload = dataUri.slice(commaIndex + 1);

  if (header.includes(';base64')) {
    return Buffer.from(payload, 'base64');
  }

  // Por si el cuerpo viene codificado con porcentaje (%xx) en vez de base64
  return Buffer.from(decodeURIComponent(payload), 'utf8');
}

async function leerCaptchaDesdeDataUri(dataUri, lang = 'eng') {
  const buffer = dataUriABuffer(dataUri);
  const worker = await createWorker(lang);

  try {
    const {
      data: { text },
    } = await worker.recognize(buffer);

    return text.replace(/\s+/g, '').trim();
  } finally {
    await worker.terminate();
  }
}

// Ejemplo de uso
const miDataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

leerCaptchaDesdeDataUri(miDataUri)
  .then((textoCaptcha) => {
    console.log('Texto del CAPTCHA:', textoCaptcha);
  })
  .catch((err) => {
    console.error('Error al procesar el Data URI:', err.message);
  });