// Motor de reglas del Hoy No Circula y contingencias ambientales.
// Las reglas son DATOS (tablas reglas_* en la BD); aquí solo está la lógica que las aplica.
// Funciones puras: no tocan BD ni reloj.
import { diaSemana, numeroSabadoDelMes, minutosDelDia, esHoraValida, NOMBRE_DIA } from './tiempo.js';

export const HOLOGRAMAS = ['00', '0', '1', '2', 'exento'];
export const PARIDADES_SABADO = ['par', 'impar', 'todas'];
export const CRITERIOS_CONTINGENCIA = ['todas', 'paridad', 'engomado_dia'];
export const FASES = ['1', '2'];

const PARES = [0, 2, 4, 6, 8];
const IMPARES = [1, 3, 5, 7, 9];
const paridadDe = (t) => (t % 2 === 0 ? 'par' : 'impar');

/**
 * Reglas por defecto. Son las mismas que BD/Juan/2026_11_30_crear_tablas_reglas_up.sql; se usan en tests y en
 * el repositorio en memoria.
 */
export const REGLAS_DEFAULT = Object.freeze({
  horario: { inicio: '05:00', fin: '22:00' },
  terminaciones: {
    5: { dia: 1, engomado: 'amarillo' }, 6: { dia: 1, engomado: 'amarillo' },
    7: { dia: 2, engomado: 'rosa' }, 8: { dia: 2, engomado: 'rosa' },
    3: { dia: 3, engomado: 'rojo' }, 4: { dia: 3, engomado: 'rojo' },
    1: { dia: 4, engomado: 'verde' }, 2: { dia: 4, engomado: 'verde' },
    9: { dia: 5, engomado: 'azul' }, 0: { dia: 5, engomado: 'azul' },
  },
  hologramas: {
    '00': { restringe_entre_semana: false, exento_total: false },
    '0': { restringe_entre_semana: false, exento_total: false },
    '1': { restringe_entre_semana: true, exento_total: false },
    '2': { restringe_entre_semana: true, exento_total: false },
    exento: { restringe_entre_semana: false, exento_total: true },
  },
  sabados: [
    { holograma: '1', paridad: 'impar', numero: 1 }, { holograma: '1', paridad: 'impar', numero: 3 },
    { holograma: '1', paridad: 'par', numero: 2 }, { holograma: '1', paridad: 'par', numero: 4 },
    ...[1, 2, 3, 4, 5].map((numero) => ({ holograma: '2', paridad: 'todas', numero })),
  ],
  contingencia: {
    '1': [
      { holograma: '2', criterio: 'todas' }, { holograma: '1', criterio: 'paridad' },
      { holograma: '0', criterio: 'engomado_dia' }, { holograma: '00', criterio: 'engomado_dia' },
    ],
    '2': [
      { holograma: '2', criterio: 'todas' }, { holograma: '1', criterio: 'todas' },
      { holograma: '0', criterio: 'paridad' }, { holograma: '00', criterio: 'paridad' },
    ],
  },
});

/** Último dígito numérico de la placa (las placas pueden terminar en letra). */
export function ultimoDigito(placa) {
  const m = String(placa).match(/(\d)\D*$/);
  return m ? Number(m[1]) : null;
}

/** Terminaciones cuyo engomado corresponde a un día entre semana (1..5). */
export function terminacionesDelDia(reglas, dia) {
  return Object.entries(reglas.terminaciones)
    .filter(([, x]) => x.dia === dia)
    .map(([t]) => Number(t));
}

export const esExento = (reglas, v) => Boolean(v.discapacidad) || Boolean(reglas.hologramas[v.holograma]?.exento_total);

function sabadosQueNoCircula(reglas, vehiculo) {
  const p = paridadDe(ultimoDigito(vehiculo.placa));
  return reglas.sabados
    .filter((s) => s.holograma === vehiculo.holograma && (s.paridad === 'todas' || s.paridad === p))
    .map((s) => s.numero);
}

/** Restricción ordinaria del Hoy No Circula para una fecha. Devuelve motivo o null. */
export function restriccionOrdinaria(reglas, fecha, vehiculo) {
  if (esExento(reglas, vehiculo)) return null;
  const t = ultimoDigito(vehiculo.placa);
  const dia = diaSemana(fecha);
  const h = vehiculo.holograma;

  const term = reglas.terminaciones[t];
  if (dia >= 1 && dia <= 5 && reglas.hologramas[h]?.restringe_entre_semana && term?.dia === dia) {
    return {
      tipo: 'hoy_no_circula',
      descripcion: `Holograma ${h}, terminación ${t} (engomado ${term.engomado}): no circula los ${NOMBRE_DIA[dia]}.`,
    };
  }

  if (dia === 6) {
    const n = numeroSabadoDelMes(fecha);
    if (sabadosQueNoCircula(reglas, vehiculo).includes(n)) {
      return {
        tipo: 'hoy_no_circula_sabado',
        descripcion: `Holograma ${h}, terminación ${t} (${paridadDe(t)}): no circula el ${n}.º sábado del mes.`,
      };
    }
  }
  return null;
}

/**
 * Construye las restricciones concretas de una contingencia a partir de las reglas de su fase.
 * Cada restricción: { hologramas: [...], terminaciones?: [...] } (sin terminaciones = todas).
 *
 * - paridad: 'par' | 'impar' → terminaciones para el criterio "paridad" (la CAMe la anuncia
 *   en cada comunicado).
 * - terminacionesEngomado: terminaciones para el criterio "engomado_dia". Por defecto, las
 *   del engomado del día (solo se pueden inferir de lunes a viernes).
 *
 * El resultado se guarda tal cual en la contingencia, así que un cambio posterior de reglas
 * no altera las contingencias ya registradas.
 */
export function restriccionesPorFase(reglas, fecha, fase, { paridad = 'impar', terminacionesEngomado } = {}) {
  const filas = reglas.contingencia[String(fase)];
  if (!filas) throw new Error(`Fase de contingencia inválida: ${fase}`);
  const dia = diaSemana(fecha);
  const porCriterio = {
    todas: undefined,
    paridad: paridad === 'par' ? PARES : IMPARES,
    engomado_dia: terminacionesEngomado ?? (dia >= 1 && dia <= 5 ? terminacionesDelDia(reglas, dia) : []),
  };

  const out = [];
  for (const criterio of CRITERIOS_CONTINGENCIA) {
    const hologramas = filas.filter((f) => f.criterio === criterio).map((f) => f.holograma);
    if (!hologramas.length) continue;
    const terminaciones = porCriterio[criterio];
    if (terminaciones === undefined) out.push({ hologramas });
    else if (terminaciones.length) out.push({ hologramas, terminaciones });
  }
  return out;
}

/** Restricción por contingencia ambiental. Devuelve motivo o null. */
export function restriccionContingencia(reglas, contingencia, vehiculo) {
  if (!contingencia || esExento(reglas, vehiculo)) return null;
  const t = ultimoDigito(vehiculo.placa);
  const aplica = contingencia.restricciones.some(
    (r) => r.hologramas.includes(vehiculo.holograma) && (!r.terminaciones || r.terminaciones.includes(t)),
  );
  if (!aplica) return null;
  return {
    tipo: 'contingencia',
    descripcion: `Contingencia ambiental Fase ${contingencia.fase === '2' ? 'II' : 'I'}: holograma ${vehiculo.holograma}, terminación ${t} no circula.`,
  };
}

/**
 * Evalúa un día completo.
 * @returns {{ restringido: boolean, motivos: object[] }}
 */
export function evaluarDia({ reglas, fecha, vehiculo, contingencia = null, suspension = null }) {
  const motivos = [];
  if (!suspension) {
    const o = restriccionOrdinaria(reglas, fecha, vehiculo);
    if (o) motivos.push(o);
  }
  const c = restriccionContingencia(reglas, contingencia, vehiculo);
  if (c) motivos.push(c);
  return { restringido: motivos.length > 0, motivos };
}

export function dentroDeHorario(reglas, hora) {
  const m = minutosDelDia(hora);
  return m >= minutosDelDia(reglas.horario.inicio) && m < minutosDelDia(reglas.horario.fin);
}

const listaSabados = (ns) => {
  if (!ns.length) return null;
  if (ns.length === 5) return 'todos los sábados';
  const txt = ns.map((n) => `${n}.º`);
  return `${txt.length > 1 ? `${txt.slice(0, -1).join(', ')} y ${txt.at(-1)}` : txt[0]} sábado del mes`;
};

/** Texto de la regla ordinaria para mostrar al usuario. */
export function resumenRegla(reglas, vehiculo) {
  const { horario } = reglas;
  if (esExento(reglas, vehiculo)) return { exento: true, descripcion: 'Exento: circula todos los días, incluso en contingencia.' };

  const t = ultimoDigito(vehiculo.placa);
  const h = vehiculo.holograma;
  const term = reglas.terminaciones[t];
  const entreSemana = reglas.hologramas[h]?.restringe_entre_semana ? term : null;
  const sabados = listaSabados([...new Set(sabadosQueNoCircula(reglas, vehiculo))].sort((a, b) => a - b));

  if (!entreSemana && !sabados) {
    return { exento: false, descripcion: `Holograma ${h}: circula todos los días; solo puede restringirse en contingencia ambiental.` };
  }
  const partes = [entreSemana && `los ${NOMBRE_DIA[entreSemana.dia]}`, sabados].filter(Boolean);
  return {
    exento: false,
    dia_entre_semana: entreSemana ? NOMBRE_DIA[entreSemana.dia] : null,
    engomado: term?.engomado ?? null,
    sabados,
    descripcion: `Holograma ${h}, terminación ${t}: no circula ${partes.join(' ni ')}, de ${horario.inicio} a ${horario.fin}.`,
  };
}

export class ReglasInvalidas extends Error {}

/** Valida y normaliza un objeto de reglas completo (para PUT /v1/admin/reglas). */
export function validarReglas(r) {
  const fallo = (m) => {
    throw new ReglasInvalidas(m);
  };
  if (!r || typeof r !== 'object') fallo('Las reglas deben ser un objeto.');
  const { horario, terminaciones, hologramas, sabados, contingencia } = r;

  if (!esHoraValida(String(horario?.inicio)) || !esHoraValida(String(horario?.fin)) || minutosDelDia(horario.inicio) >= minutosDelDia(horario.fin)) {
    fallo('horario: "inicio" y "fin" en HH:MM, con inicio < fin.');
  }

  const term = {};
  for (let t = 0; t <= 9; t++) {
    const x = terminaciones?.[t];
    if (!x || !Number.isInteger(x.dia) || x.dia < 1 || x.dia > 5 || typeof x.engomado !== 'string' || !x.engomado.trim()) {
      fallo(`terminaciones.${t}: requiere "dia" (1-5) y "engomado".`);
    }
    term[t] = { dia: x.dia, engomado: x.engomado.trim().slice(0, 20) };
  }

  const hol = {};
  for (const h of HOLOGRAMAS) {
    const x = hologramas?.[h];
    if (!x || typeof x.restringe_entre_semana !== 'boolean' || typeof x.exento_total !== 'boolean') {
      fallo(`hologramas.${h}: requiere "restringe_entre_semana" y "exento_total" (booleanos).`);
    }
    hol[h] = { restringe_entre_semana: x.restringe_entre_semana, exento_total: x.exento_total };
  }

  if (!Array.isArray(sabados)) fallo('"sabados" debe ser un arreglo.');
  const vistos = new Set();
  const sab = sabados.map((s, i) => {
    if (!HOLOGRAMAS.includes(s?.holograma) || !PARIDADES_SABADO.includes(s.paridad) || !Number.isInteger(s.numero) || s.numero < 1 || s.numero > 5) {
      fallo(`sabados[${i}]: requiere "holograma", "paridad" (par|impar|todas) y "numero" (1-5).`);
    }
    const k = `${s.holograma}|${s.paridad}|${s.numero}`;
    if (vistos.has(k)) fallo(`sabados[${i}] está duplicado.`);
    vistos.add(k);
    return { holograma: s.holograma, paridad: s.paridad, numero: s.numero };
  });

  const cont = {};
  for (const f of FASES) {
    const filas = contingencia?.[f];
    if (!Array.isArray(filas)) fallo(`contingencia.${f} debe ser un arreglo.`);
    const hs = new Set();
    cont[f] = filas.map((x, i) => {
      if (!HOLOGRAMAS.includes(x?.holograma) || !CRITERIOS_CONTINGENCIA.includes(x.criterio)) {
        fallo(`contingencia.${f}[${i}]: requiere "holograma" y "criterio" (${CRITERIOS_CONTINGENCIA.join('|')}).`);
      }
      if (hs.has(x.holograma)) fallo(`contingencia.${f}: holograma ${x.holograma} repetido.`);
      hs.add(x.holograma);
      return { holograma: x.holograma, criterio: x.criterio };
    });
  }

  return { horario: { inicio: horario.inicio, fin: horario.fin }, terminaciones: term, hologramas: hol, sabados: sab, contingencia: cont };
}
