// Módulos ensamblados con adaptadores en memoria, para las pruebas de la API.
import { crearModuloMultas } from '../../src/contextos/multas/infraestructura/modulo.js';
import { crearRepositorioConsultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RepositorioConsultasMemoria.js';
import { crearRegistroMultasMemoria } from '../../src/contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';

/**
 * Por defecto sin fuentes, para que ninguna prueba consulte el portal real por accidente.
 * @param {Partial<Parameters<typeof crearModuloMultas>[0]>} [opciones]
 */
export function moduloMultasDePrueba(opciones = {}) {
  return crearModuloMultas({
    repositorioConsultas: crearRepositorioConsultasMemoria(),
    registro: crearRegistroMultasMemoria(),
    fuentes: {},
    resolutorCaptcha: null, // nunca la consola real en pruebas
    ...opciones,
  });
}
