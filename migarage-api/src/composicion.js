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
import { crearModuloRepuve } from './contextos/repuve/infraestructura/modulo.js';
import { crearRepositorioRepuveMysql } from './contextos/repuve/infraestructura/persistencia/RepositorioRepuveMysql.js';
import { crearRepositorioRepuveMemoria } from './contextos/repuve/infraestructura/persistencia/RepositorioRepuveMemoria.js';
import { crearModuloFlota } from './contextos/flota/infraestructura/modulo.js';
import { crearRepositorioFlotaMysql } from './contextos/flota/infraestructura/persistencia/RepositorioFlotaMysql.js';
import { crearRepositorioFlotaMemoria } from './contextos/flota/infraestructura/persistencia/RepositorioFlotaMemoria.js';
import { crearModuloNotificaciones } from './contextos/notificaciones/infraestructura/modulo.js';
import { enviadorDesdeEntorno } from './contextos/notificaciones/infraestructura/externos/EnviadorFcm.js';
import { crearRepositorioEnviosMysql, crearRepositorioTelefonosMysql } from './contextos/notificaciones/infraestructura/persistencia/RepositoriosNotificacionesMysql.js';
import { crearRepositorioEnviosMemoria, crearRepositorioTelefonosMemoria } from './contextos/notificaciones/infraestructura/persistencia/RepositoriosNotificacionesMemoria.js';

/** @typedef {ReturnType<typeof componerContextos>} Contextos */

/**
 * Conecta los contextos ya construidos. La consulta vehicular se arma sobre circulación, multas, verificación y REPUVE.
 * @param {object} modulos
 * @param {ReturnType<typeof crearModuloCirculacion>} modulos.circulacion
 * @param {ReturnType<typeof crearModuloMultas>} modulos.multas
 * @param {ReturnType<typeof crearModuloVerificacion>} [modulos.verificacion]
 * @param {ReturnType<typeof crearModuloRepuve>} [modulos.repuve]  por defecto en memoria y sin proveedor
 * @param {ReturnType<typeof crearModuloFlota>} [modulos.flota]  con flota, la API responde multas y REPUVE desde la base de datos;
 *   sin ella (pruebas de cada contexto) se consultan las fuentes en vivo
 * @param {ReturnType<typeof crearModuloNotificaciones>} [modulos.notificaciones]
 */
export function componerContextos({
  circulacion,
  multas,
  verificacion = crearModuloVerificacion(),
  repuve = crearModuloRepuve({ repositorio: crearRepositorioRepuveMemoria(), fuente: null }),
  flota,
  notificaciones,
}) {
  return {
    circulacion,
    multas,
    verificacion,
    repuve,
    consultaVehicular: crearModuloConsultaVehicular({ circulacion, multas, verificacion, repuve, flota }),
    flota,
    notificaciones,
  };
}

/**
 * Contextos con los adaptadores de producción (MySQL) o, sin pool, de demo (memoria).
 * @param {{ pool: import('mysql2/promise').Pool | null }} deps
 */
export function crearContextos({ pool }) {
  const circulacion = crearModuloCirculacion({
    repositorio: pool ? crearRepositorioCirculacionMysql({ pool }) : crearRepositorioCirculacionMemoria(),
    fuenteContingencia: crearFuenteContingencia(),
  });
  const multas = crearModuloMultas({
    repositorioConsultas: pool ? crearRepositorioConsultasMysql({ pool }) : crearRepositorioConsultasMemoria(),
    registro: pool ? crearRegistroMultasMysql({ pool }) : crearRegistroMultasMemoria(),
  });
  const repuve = crearModuloRepuve({ repositorio: pool ? crearRepositorioRepuveMysql({ pool }) : crearRepositorioRepuveMemoria() });
  const verificacion = crearModuloVerificacion();
  const flota = crearModuloFlota({
    repositorio: pool ? crearRepositorioFlotaMysql({ pool }) : crearRepositorioFlotaMemoria(),
    circulacion, multas, repuve, verificacion,
  });
  const notificaciones = crearModuloNotificaciones({
    flota, circulacion,
    telefonos: pool ? crearRepositorioTelefonosMysql({ pool }) : crearRepositorioTelefonosMemoria(),
    envios: pool ? crearRepositorioEnviosMysql({ pool }) : crearRepositorioEnviosMemoria(),
    enviador: enviadorDesdeEntorno(),
  });
  return componerContextos({ circulacion, multas, verificacion, repuve, flota, notificaciones });
}
