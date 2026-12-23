// Puertos del contexto de multas. Son solo contratos (JSDoc); la infraestructura los implementa.

/** @typedef {import('../dominio/Multa.js').DatosMulta} DatosMulta */
/** @typedef {import('../dominio/resultado.js').DocumentoResultado} DocumentoResultado */
/** @typedef {import('../dominio/ConsultaPendiente.js').ConsultaPendiente} ConsultaPendiente */
/** @typedef {import('../dominio/importacion.js').FilaRegistro} FilaRegistro */
/** @typedef {import('../dominio/cobertura.js').EstadoFuenteRegistro} EstadoFuenteRegistro */

/** @typedef {{ mime: string, base64: string }} ImagenCaptcha */

/**
 * Lo que entrega un portal en vivo al consultar una placa.
 * @typedef {object} RespuestaPortal
 * @property {DatosMulta[]} multas
 * @property {number | null} [totalMultas]
 * @property {number | null} [montoTotal]
 * @property {Record<string, unknown>} [adicionales]
 */

/**
 * Portal oficial que se consulta en vivo y puede pedir CAPTCHA (p. ej. SAF CDMX).
 * Errores esperados (ErrorDominio): CAPTCHA_INCORRECTO, SESION_EXPIRADA, PLACA_RECHAZADA,
 * PORTAL_NO_DISPONIBLE, RESPUESTA_NO_RECONOCIDA, TIEMPO_AGOTADO.
 * @typedef {object} FuenteInteractiva
 * @property {'interactiva'} tipo
 * @property {string} nombre
 * @property {() => Promise<{ sesion: unknown, captcha: ImagenCaptcha | null }>} iniciar
 * @property {(sesion: unknown, placa: string, captcha: string | null) => Promise<RespuestaPortal>} consultar
 */

/**
 * Registro importado de un estado (p. ej. Morelos, desde un CSV oficial).
 * @typedef {object} FuenteRegistro
 * @property {'registro'} tipo
 * @property {string} nombre
 * @property {(placa: string) => Promise<{ estadoFuente: EstadoFuenteRegistro | null, ultimaSincronizacion: string | null, multas: DatosMulta[] }>} buscar
 */

/** @typedef {FuenteInteractiva | FuenteRegistro} FuenteMultas */

/**
 * Historial de resultados (y caché de la última consulta por placa).
 * @typedef {object} RepositorioConsultas
 * @property {(resultado: DocumentoResultado, usuario: string) => Promise<void>} guardar
 * @property {(estado: string, placa: string) => Promise<DocumentoResultado | null>} ultima
 */

/**
 * Consultas que esperan el CAPTCHA. Son efímeras (expiran solas); hoy en memoria, mañana Redis.
 * @typedef {object} AlmacenPendientes
 * @property {(c: ConsultaPendiente) => Promise<void>} guardar
 * @property {(id: string) => Promise<ConsultaPendiente | null>} obtener
 * @property {(id: string) => Promise<void>} eliminar
 */

/**
 * Una persona del lado del servidor (operador) que lee el CAPTCHA y teclea el texto.
 * Devuelve null si no hubo respuesta a tiempo; entonces la API responde con el CAPTCHA como siempre.
 * @typedef {object} ResolutorCaptcha
 * @property {(d: { consultaId: string, entidad: string, placa: string, captcha: ImagenCaptcha, expiraEnSegundos: number, error?: { codigo: string, mensaje: string } }) => Promise<string | null>} pedirTexto
 */

/**
 * Escritura del registro importado de multas de un estado.
 * @typedef {object} RepositorioRegistro
 * @property {(entidad: string) => Promise<string>} iniciarImportacion  devuelve el id de la importación
 * @property {(entidad: string, fila: FilaRegistro) => Promise<void>} guardarMulta  inserta o actualiza por idExterno
 * @property {(id: string, r: { estatus: string, leidas: number, insertadas: number, rechazadas: number, errores: object[] }) => Promise<void>} terminarImportacion
 * @property {(entidad: string, estado: EstadoFuenteRegistro, sincronizadoEn: Date) => Promise<void>} actualizarEstadoFuente
 */

export {};
