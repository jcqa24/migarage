// Puertos del contexto flota. Son solo contratos (JSDoc); la infraestructura los implementa.
// Los consultores son la vista que flota necesita de circulación, multas y REPUVE.

/** @typedef {import('../dominio/VehiculoCliente.js').VehiculoCliente} VehiculoCliente */
/** @typedef {import('../dominio/VehiculoCliente.js').Registro} Registro */
/** @typedef {import('../dominio/VehiculoCliente.js').NoCircula} NoCircula */
/** @typedef {{ clienteId: string, placa: string, holograma: string, discapacidad: boolean }} AutoRegistrado */
/** @typedef {import('../dominio/VehiculoCliente.js').DatosRepuve} DatosRepuve */

/**
 * @typedef {object} RepositorioFlota
 * @property {(r: Registro, en: Date) => Promise<VehiculoCliente>} guardarRegistro
 *   crea el vehículo o actualiza sus datos de registro (por cliente y placa), sin tocar lo sincronizado
 * @property {(v: VehiculoCliente, entidades: string[]) => Promise<void>} guardarSituacion
 *   guarda en una transacción lo sincronizado y reemplaza las multas de `entidades`; no toca los datos de registro
 * @property {(clienteId: string, placa: string) => Promise<VehiculoCliente | null>} obtener
 * @property {(id: number) => Promise<VehiculoCliente | null>} obtenerPorId
 * @property {(clienteId: string) => Promise<VehiculoCliente[]>} listarCliente  por placa
 * @property {() => Promise<AutoRegistrado[]>} listarAutos  los de todos los clientes, sin motos
 * @property {(placa: string) => Promise<VehiculoCliente[]>} listarPorPlaca  la misma placa puede tenerla más de un cliente
 * @property {(antesDe: Date) => Promise<number[]>} idsSinSincronizarDesde  nunca sincronizados o con su último intento antes de esa hora
 * @property {(codigo: string) => Promise<VehiculoCliente[]>} listarConError  con ese código de error en alguna fuente
 * @property {(clienteId: string, placa: string) => Promise<boolean>} eliminar  con sus multas y boletas
 * @property {(vehiculoId: number, semestre: string, b: import('../dominio/Boleta.js').Boleta, en: Date) => Promise<void>} guardarBoleta  reemplaza la de ese semestre
 * @property {(vehiculoIds: number[], semestre: string) => Promise<Map<number, DatosBoleta>>} boletasDe  sin el archivo
 * @property {(vehiculoId: number, semestre: string) => Promise<import('../dominio/Boleta.js').Boleta | null>} obtenerBoleta
 */

/**
 * @typedef {object} ConsultorNoCircula
 * @property {(v: Pick<Registro, 'placa' | 'holograma' | 'discapacidad'>) => Promise<NoCircula>} calcular
 */

/**
 * `documento` es el resultado público del contexto multas (total_multas, cobertura, multas, tenencia…).
 * @typedef {{ estatus: 'completada', documento: Record<string, any> }} MultasCompletadas
 * @typedef {{ estatus: 'requiere_captcha', consultaId: string, captcha: { mime: string, base64: string }, expiraEnSegundos: number, error?: { codigo: string, mensaje: string } }} MultasConCaptcha
 *
 * @typedef {object} ConsultorMultas
 * @property {(d: { entidad: string, placa: string }) => Promise<MultasCompletadas | MultasConCaptcha>} consultar
 *   lanza ESTADO_NO_SOPORTADO si la entidad no tiene fuente
 * @property {(d: { consultaId: string, captcha: unknown }) => Promise<MultasCompletadas | MultasConCaptcha>} resolverCaptcha
 */

/**
 * @typedef {object} ConsultorRepuve
 * @property {(placa: string) => Promise<DatosRepuve>} consultar  lanza SIN_FUENTE si no hay proveedor
 */

/** @typedef {{ mime: string, subidaEn: string }} DatosBoleta */

/**
 * Calendario de verificación. Es un cálculo local: se hace al leer y no se guarda.
 * @typedef {object} Verificacion
 * @property {string} estatus  programada, exento, voluntaria, pendiente, no_aplica o desconocido
 * @property {number | null} anio
 * @property {{ inicio: string, fin: string } | null} periodo
 * @property {string | null} tipoPrograma
 * @property {string | null} fuente
 * @property {string | null} mensaje
 *
 * @typedef {object} ConsultorVerificacion
 * @property {(v: Pick<Registro, 'placa' | 'estadoRegistro'>) => Promise<Verificacion>} consultar  lanza ESTADO_NO_SOPORTADO si no hay calendario
 */

/** @typedef {{ error: (mensaje: string, e: unknown) => void }} Bitacora */

export {};
