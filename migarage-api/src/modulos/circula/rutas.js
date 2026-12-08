// Módulo circula: Hoy No Circula + contingencias ambientales en CDMX.
//   publico -> montado en /v1/circula (Bearer)
//   admin   -> montado en /v1/admin   (X-Admin-Key)
import express from 'express';
import { ahoraCdmx, esFechaValida, esHoraValida, sumarDias, diaSemana, NOMBRE_DIA, ZONA } from './tiempo.js';
import { HOLOGRAMAS, evaluarDia, dentroDeHorario, resumenRegla, restriccionesPorFase, ultimoDigito, validarReglas, ReglasInvalidas } from './reglas.js';
import { sincronizarContingencia } from './contingencias/monitor.js';
import { ErrorApi } from '../../comun/errores.js';
import { normalizarPlaca } from '../../comun/placa.js';

const DIAS_DEFAULT = 30;
const DIAS_MAX = 90;

function validarFecha(f, campo = 'fecha') {
  if (!esFechaValida(String(f))) throw new ErrorApi(400, 'FECHA_INVALIDA', `"${campo}" debe tener formato YYYY-MM-DD.`);
  return String(f);
}

function validarHolograma(h) {
  const s = String(h);
  if (!HOLOGRAMAS.includes(s)) throw new ErrorApi(400, 'HOLOGRAMA_INVALIDO', `Holograma inválido. Valores: ${HOLOGRAMAS.join(', ')}.`);
  return s;
}

function validarTerminaciones(t) {
  if (!Array.isArray(t) || !t.every((x) => Number.isInteger(x) && x >= 0 && x <= 9)) {
    throw new ErrorApi(400, 'TERMINACIONES_INVALIDAS', 'Las terminaciones deben ser un arreglo de dígitos 0-9.');
  }
  return [...new Set(t)];
}

function validarRestricciones(rs) {
  if (!Array.isArray(rs) || rs.length === 0) throw new ErrorApi(400, 'RESTRICCIONES_INVALIDAS', '"restricciones" debe ser un arreglo no vacío.');
  return rs.map((r) => {
    if (!Array.isArray(r?.hologramas) || !r.hologramas.length) {
      throw new ErrorApi(400, 'RESTRICCIONES_INVALIDAS', 'Cada restricción necesita "hologramas".');
    }
    const out = { hologramas: r.hologramas.map(validarHolograma) };
    if (r.terminaciones !== undefined) out.terminaciones = validarTerminaciones(r.terminaciones);
    return out;
  });
}

/**
 * @param {object} deps
 * @param {object} deps.repo                  repositorio (MySQL o memoria)
 * @param {object} [deps.fuenteContingencia]  fuente automática (opcional)
 * @param {Function} [deps.reloj]             () => { fecha, hora } en CDMX (inyectable para tests)
 * @param {number} [deps.ttlReglasMs]         cuánto tiempo se cachean las reglas leídas de la BD
 */
export function crearModuloCircula({
  repo,
  fuenteContingencia = null,
  reloj = ahoraCdmx,
  ttlReglasMs = Number(process.env.REGLAS_TTL_SEG ?? 60) * 1000,
}) {
  // Caché de reglas: evita 5 consultas por petición. Un PUT /v1/admin/reglas la invalida;
  // cambios hechos directo en la BD se ven a más tardar en ttlReglasMs.
  let cacheReglas = null;
  const obtenerReglas = async () => {
    if (!cacheReglas || Date.now() - cacheReglas.t > ttlReglasMs) cacheReglas = { t: Date.now(), r: await repo.obtenerReglas() };
    return cacheReglas.r;
  };

  // La app manda holograma y discapacidad en el body. Si la placa está en la tabla
  // `vehiculos` (corrección manual de un admin), esa información gana.
  async function resolverVehiculo(b) {
    const placa = normalizarPlaca(b.placa);
    if (!placa) throw new ErrorApi(400, 'PLACA_REQUERIDA', 'Envía "placa".');
    if (ultimoDigito(placa) === null) throw new ErrorApi(400, 'PLACA_INVALIDA', 'La placa debe contener al menos un dígito.');
    const registrado = await repo.obtenerVehiculo(placa);
    if (registrado) return { vehiculo: registrado, fuente_holograma: 'registro' };
    if (b.holograma === undefined || b.holograma === null) {
      throw new ErrorApi(422, 'HOLOGRAMA_REQUERIDO', 'Envía "holograma": "00" | "0" | "1" | "2" | "exento".');
    }
    return {
      vehiculo: { placa, holograma: validarHolograma(b.holograma), discapacidad: b.discapacidad === true || b.discapacidad === 'true' },
      fuente_holograma: 'app',
    };
  }

  async function datosDelRango(desde, hasta) {
    const [cs, ss] = await Promise.all([repo.contingenciasEntre(desde, hasta), repo.suspensionesEntre(desde, hasta)]);
    return { contingencias: new Map(cs.map((c) => [c.fecha, c])), suspensiones: new Map(ss.map((s) => [s.fecha, s])) };
  }

  const resumenContingencia = (c) => c && { fase: c.fase, fuente: c.fuente, notas: c.notas ?? null };

  // ---------- Consultas de la app ----------
  const publico = express.Router();

  // ¿Circula? Body: { placa, holograma, discapacidad?, fecha?: YYYY-MM-DD, hora?: HH:MM }
  publico.post('/consultas', async (req, res) => {
    const b = req.body ?? {};
    const { vehiculo, fuente_holograma } = await resolverVehiculo(b);
    const reglas = await obtenerReglas();
    const ahora = reloj();
    const fecha = b.fecha ? validarFecha(b.fecha) : ahora.fecha;
    let hora = null;
    if (b.hora !== undefined && b.hora !== null) {
      if (!esHoraValida(String(b.hora))) throw new ErrorApi(400, 'HORA_INVALIDA', '"hora" debe tener formato HH:MM (24 h).');
      hora = String(b.hora);
    } else if (fecha === ahora.fecha) {
      hora = ahora.hora;
    }

    const { contingencias, suspensiones } = await datosDelRango(fecha, fecha);
    const contingencia = contingencias.get(fecha) ?? null;
    const suspension = suspensiones.get(fecha) ?? null;
    const { restringido, motivos } = evaluarDia({ reglas, fecha, vehiculo, contingencia, suspension });
    // Sin hora (otra fecha sin "hora") se evalúa el día completo.
    const enHorario = hora === null ? true : dentroDeHorario(reglas, hora);

    res.json({
      placa: vehiculo.placa,
      holograma: vehiculo.holograma,
      fuente_holograma,
      fecha,
      dia: NOMBRE_DIA[diaSemana(fecha)],
      hora,
      zona_horaria: ZONA,
      circula: !(restringido && enHorario),
      restriccion_en_el_dia: restringido,
      horario_restriccion: reglas.horario,
      motivos,
      contingencia: resumenContingencia(contingencia),
      programa_suspendido: suspension ? suspension.motivo : null,
    });
  });

  // Días en que no circula. Body: { placa, holograma, discapacidad?, desde?: YYYY-MM-DD, dias?: 1..90 }
  publico.post('/dias-no-circula', async (req, res) => {
    const b = req.body ?? {};
    const { vehiculo, fuente_holograma } = await resolverVehiculo(b);
    const reglas = await obtenerReglas();
    const desde = b.desde ? validarFecha(b.desde, 'desde') : reloj().fecha;
    const dias = b.dias === undefined ? DIAS_DEFAULT : Number(b.dias);
    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAX) {
      throw new ErrorApi(400, 'DIAS_INVALIDO', `"dias" debe ser un entero entre 1 y ${DIAS_MAX}.`);
    }
    const hasta = sumarDias(desde, dias - 1);
    const { contingencias, suspensiones } = await datosDelRango(desde, hasta);

    const lista = [];
    for (let i = 0; i < dias; i++) {
      const fecha = sumarDias(desde, i);
      const contingencia = contingencias.get(fecha) ?? null;
      const { restringido, motivos } = evaluarDia({ reglas, fecha, vehiculo, contingencia, suspension: suspensiones.get(fecha) ?? null });
      if (restringido) lista.push({ fecha, dia: NOMBRE_DIA[diaSemana(fecha)], motivos, contingencia: resumenContingencia(contingencia) });
    }

    res.json({
      placa: vehiculo.placa,
      holograma: vehiculo.holograma,
      fuente_holograma,
      regla: resumenRegla(reglas, vehiculo),
      horario_restriccion: reglas.horario,
      desde,
      hasta,
      dias_no_circula: lista,
      nota: 'Las contingencias se incluyen solo cuando ya fueron anunciadas.',
    });
  });

  // ---------- Administración ----------
  const admin = express.Router();

  admin.get('/vehiculos/:placa', async (req, res) => {
    const v = await repo.obtenerVehiculo(normalizarPlaca(req.params.placa));
    if (!v) throw new ErrorApi(404, 'NO_ENCONTRADO', 'Vehículo no registrado.');
    res.json(v);
  });
  admin.put('/vehiculos/:placa', async (req, res) => {
    const placa = normalizarPlaca(req.params.placa);
    if (ultimoDigito(placa) === null) throw new ErrorApi(400, 'PLACA_INVALIDA', 'La placa debe contener al menos un dígito.');
    const v = await repo.guardarVehiculo({ placa, holograma: validarHolograma(req.body?.holograma), discapacidad: req.body?.discapacidad === true });
    res.json(v);
  });
  admin.delete('/vehiculos/:placa', async (req, res) => {
    const ok = await repo.eliminarVehiculo(normalizarPlaca(req.params.placa));
    if (!ok) throw new ErrorApi(404, 'NO_ENCONTRADO', 'Vehículo no registrado.');
    res.status(204).end();
  });

  // Body: { fecha, fase: 1|2, paridad?: 'par'|'impar', terminaciones_engomado?: [..], restricciones?: [..], notas? }
  // Sin "restricciones", se arman con las reglas de la fase (tabla reglas_contingencia).
  admin.post('/contingencias', async (req, res) => {
    const b = req.body ?? {};
    const fecha = validarFecha(b.fecha);
    const fase = String(b.fase);
    if (!['1', '2'].includes(fase)) throw new ErrorApi(400, 'FASE_INVALIDA', '"fase" debe ser 1 o 2.');
    if (b.paridad !== undefined && !['par', 'impar'].includes(b.paridad)) {
      throw new ErrorApi(400, 'PARIDAD_INVALIDA', '"paridad" debe ser "par" o "impar".');
    }
    let restricciones;
    if (b.restricciones !== undefined) {
      restricciones = validarRestricciones(b.restricciones);
    } else {
      const reglas = await obtenerReglas();
      if (b.paridad === undefined && reglas.contingencia[fase].some((x) => x.criterio === 'paridad')) {
        throw new ErrorApi(400, 'PARIDAD_REQUERIDA', 'Envía "paridad" (par|impar) según el comunicado de la CAMe, o "restricciones" explícitas.');
      }
      const te = b.terminaciones_engomado === undefined ? undefined : validarTerminaciones(b.terminaciones_engomado);
      restricciones = restriccionesPorFase(reglas, fecha, fase, { paridad: b.paridad, terminacionesEngomado: te });
    }
    const c = { fecha, fase, restricciones, fuente: 'manual', notas: b.notas ? String(b.notas).slice(0, 500) : null };
    await repo.guardarContingencia(c);
    res.status(201).json(c);
  });
  admin.get('/contingencias', async (req, res) => {
    const hoy = reloj().fecha;
    const desde = req.query.desde ? validarFecha(req.query.desde, 'desde') : hoy;
    const hasta = req.query.hasta ? validarFecha(req.query.hasta, 'hasta') : sumarDias(desde, 30);
    res.json(await repo.contingenciasEntre(desde, hasta));
  });
  admin.delete('/contingencias/:fecha', async (req, res) => {
    const ok = await repo.eliminarContingencia(validarFecha(req.params.fecha));
    if (!ok) throw new ErrorApi(404, 'NO_ENCONTRADO', 'No hay contingencia en esa fecha.');
    res.status(204).end();
  });
  admin.post('/contingencias/sincronizar', async (_req, res) => {
    if (!fuenteContingencia) throw new ErrorApi(409, 'SIN_FUENTE', 'CONTINGENCIA_URL no está configurada.');
    res.json(await sincronizarContingencia({ fuente: fuenteContingencia, repo, ahora: reloj() }));
  });

  admin.post('/suspensiones', async (req, res) => {
    const fecha = validarFecha(req.body?.fecha);
    const motivo = String(req.body?.motivo ?? '').trim().slice(0, 200);
    if (!motivo) throw new ErrorApi(400, 'MOTIVO_REQUERIDO', 'Envía "motivo".');
    res.status(201).json(await repo.guardarSuspension({ fecha, motivo }));
  });
  admin.get('/suspensiones', async (req, res) => {
    const desde = req.query.desde ? validarFecha(req.query.desde, 'desde') : reloj().fecha;
    const hasta = req.query.hasta ? validarFecha(req.query.hasta, 'hasta') : sumarDias(desde, 365);
    res.json(await repo.suspensionesEntre(desde, hasta));
  });
  admin.delete('/suspensiones/:fecha', async (req, res) => {
    const ok = await repo.eliminarSuspension(validarFecha(req.params.fecha));
    if (!ok) throw new ErrorApi(404, 'NO_ENCONTRADO', 'No hay suspensión en esa fecha.');
    res.status(204).end();
  });

  // Reglas del programa (tablas reglas_*). PUT reemplaza el conjunto completo.
  admin.get('/reglas', async (_req, res) => {
    res.json(await repo.obtenerReglas());
  });
  admin.put('/reglas', async (req, res) => {
    const reglas = await repo.guardarReglas(validarReglas(req.body));
    cacheReglas = null;
    res.json(reglas);
  });

  // Errores propios del módulo -> formato común
  const traducir = (e, _req, _res, next) =>
    next(e instanceof ReglasInvalidas ? new ErrorApi(400, 'REGLAS_INVALIDAS', e.message) : e);
  publico.use(traducir);
  admin.use(traducir);

  return { publico, admin, salud: async () => ({ zona_horaria: ZONA, ahora: reloj() }) };
}
