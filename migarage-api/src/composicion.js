// Raíz de composición: el único lugar que elige los adaptadores concretos y conecta los contextos entre sí.
// app.js solo monta HTTP sobre lo que se arma aquí; server.js decide si es producción (MySQL) o demo (memoria).
import { crearModuloCirculacion } from './contextos/circulacion/infraestructura/modulo.js';
import { crearRepositorioCirculacionMysql } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMysql.js';
import { crearRepositorioCirculacionMemoria } from './contextos/circulacion/infraestructura/persistencia/RepositorioCirculacionMemoria.js';
import { crearFuenteContingencia } from './contextos/circulacion/infraestructura/externos/FuenteContingenciaHttp.js';
import { crearModuloMultas } from './contextos/multas/infraestructura/modulo.js';
import { crearRepositorioConsultasMysql } from './contextos/multas/infraestructura/persistencia/RepositorioConsultasMysql.js';
import { crearRepositorioConsultasMemoria } from './contextos/multas/infraestructura/persistencia/RepositorioConsultasMemoria.js';
import { crearRegistroMultasMysql } from './contextos/multas/infraestructura/persistencia/RegistroMultasMysql.js';
import { crearRegistroMultasMemoria } from './contextos/multas/infraestructura/persistencia/RegistroMultasMemoria.js';
import { crearModuloVerificacion } from './contextos/verificacion/infraestructura/modulo.js';
import { crearModuloConsultaVehicular } from './contextos/consulta-vehicular/infraestructura/modulo.js';

/** @typedef {ReturnType<typeof componerContextos>} Contextos */

/**
 * Conecta los contextos ya construidos. La consulta vehicular se arma sobre los otros tres.
 * @param {object} modulos
 * @param {ReturnType<typeof crearModuloCirculacion>} modulos.circulacion
 * @param {ReturnType<typeof crearModuloMultas>} modulos.multas
 * @param {ReturnType<typeof crearModuloVerificacion>} [modulos.verificacion]
 */
export function componerContextos({ circulacion, multas, verificacion = crearModuloVerificacion() }) {
  return {
    circulacion,
    multas,
    verificacion,
    consultaVehicular: crearModuloConsultaVehicular({ circulacion, multas, verificacion }),
  };
}

/**
 * Contextos con los adaptadores de producción (MySQL) o, sin pool, de demo (memoria).
 * @param {{ pool: import('mysql2/promise').Pool | null }} deps
 */
export function crearContextos({ pool }) {
  return componerContextos({
    circulacion: crearModuloCirculacion({
      repositorio: pool ? crearRepositorioCirculacionMysql({ pool }) : crearRepositorioCirculacionMemoria(),
      fuenteContingencia: crearFuenteContingencia(),
    }),
    multas: crearModuloMultas({
      repositorioConsultas: pool ? crearRepositorioConsultasMysql({ pool }) : crearRepositorioConsultasMemoria(),
      registro: pool ? crearRegistroMultasMysql({ pool }) : crearRegistroMultasMemoria(),
    }),
  });
}
