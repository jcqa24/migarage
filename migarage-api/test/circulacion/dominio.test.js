import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluarDia, restriccionesPorFase as rpf, dentroDeHorario as dh, resumenRegla, validarReglas, REGLAS_DEFAULT as R } from '../../src/contextos/circulacion/dominio/reglas.js';
import { fechaObjetivo, normalizarRestricciones } from '../../src/contextos/circulacion/dominio/contingencia.js';
import { Vehiculo } from '../../src/contextos/circulacion/dominio/Vehiculo.js';
import { ErrorDominio } from '../../src/compartido/dominio/ErrorDominio.js';
import { interpretarComunicado } from '../../src/contextos/circulacion/infraestructura/externos/FuenteContingenciaHttp.js';
import { ahoraCdmx } from '../../src/contextos/circulacion/infraestructura/externos/reloj-cdmx.js';

const v = (placa, holograma, discapacidad = false) => Vehiculo.crear({ placa, holograma, discapacidad });
const r = (fecha, veh, extra = {}) => evaluarDia({ reglas: R, fecha, vehiculo: veh, ...extra }).restringido;
const restriccionesPorFase = (...a) => rpf(R, ...a);
const dentroDeHorario = (h) => dh(R, h);

test('Vehiculo: terminación numérica, aunque la placa termine en letra', () => {
  assert.equal(v('MAB1235', '1').terminacion, 5);
  assert.equal(v('ABC123D', '1').terminacion, 3);
  assert.throws(() => v('ABCDE', '1'), { codigo: 'PLACA_INVALIDA' });
  assert.throws(() => v('ABC1235', '9'), { codigo: 'HOLOGRAMA_INVALIDO' });
  assert.equal(v('ABC1235', '1', 'true').discapacidad, true);
  assert.equal(v('ABC1235', '1', 'si').discapacidad, false);
});

test('entre semana por terminación (hologramas 1 y 2)', () => {
  // 2026-11-30 es lunes: 5 y 6
  assert.ok(r('2026-11-30', v('ABC1235', '1')));
  assert.ok(r('2026-11-30', v('ABC1236', '2')));
  assert.ok(!r('2026-11-30', v('ABC1237', '1')));
  // 2026-12-01 martes: 7 y 8
  assert.ok(r('2026-12-01', v('ABC1237', '1')));
});

test('holograma 0, 00, exento y discapacidad circulan diario', () => {
  for (const h of ['0', '00', 'exento']) assert.ok(!r('2026-11-30', v('ABC1235', h)));
  assert.ok(!r('2026-11-30', v('ABC1235', '1', true)));
});

test('sábados: holograma 1 impar 1.º y 3.º, par 2.º y 4.º, 5.º libre; holograma 2 todos', () => {
  const impar = v('ABC1231', '1');
  const par = v('ABC1232', '1');
  assert.deepEqual(['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26', '2027-01-30'].map((f) => r(f, impar)), [true, false, true, false, false]);
  assert.deepEqual(['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26', '2027-01-30'].map((f) => r(f, par)), [false, true, false, true, false]);
  assert.ok(r('2027-01-30', v('ABC1231', '2')));
});

test('domingo nadie tiene restricción ordinaria', () => {
  assert.ok(!r('2026-12-06', v('ABC1231', '2')));
});

test('suspensión anula la restricción ordinaria pero no la contingencia', () => {
  const s = { fecha: '2026-11-30', motivo: 'festivo' };
  assert.ok(!r('2026-11-30', v('ABC1235', '1'), { suspension: s }));
  const c = { fecha: '2026-11-30', fase: '1', restricciones: restriccionesPorFase('2026-11-30', '1', { paridad: 'impar' }) };
  assert.ok(r('2026-11-30', v('ABC1235', '1'), { suspension: s, contingencia: c }));
});

test('contingencia Fase I', () => {
  const c = { fecha: '2026-12-01', fase: '1', restricciones: restriccionesPorFase('2026-12-01', '1', { paridad: 'par' }) };
  assert.ok(r('2026-12-01', v('ABC1231', '2'), { contingencia: c })); // todo holograma 2
  assert.ok(r('2026-12-01', v('ABC1232', '1'), { contingencia: c })); // h1 par
  assert.ok(!r('2026-12-01', v('ABC1233', '1'), { contingencia: c })); // h1 impar
  assert.ok(r('2026-12-01', v('ABC1238', '0'), { contingencia: c })); // h0 engomado del martes (7,8)
  assert.ok(!r('2026-12-01', v('ABC1231', '00'), { contingencia: c }));
  assert.ok(!r('2026-12-01', v('ABC1231', 'exento'), { contingencia: c }));
});

test('contingencia Fase II', () => {
  const c = { fecha: '2026-12-01', fase: '2', restricciones: restriccionesPorFase('2026-12-01', '2', { paridad: 'impar' }) };
  assert.ok(r('2026-12-01', v('ABC1232', '1'), { contingencia: c }));
  assert.ok(r('2026-12-01', v('ABC1231', '00'), { contingencia: c }));
  assert.ok(!r('2026-12-01', v('ABC1232', '0'), { contingencia: c }));
});

test('horario 05:00 a 22:00', () => {
  assert.ok(!dentroDeHorario('04:59'));
  assert.ok(dentroDeHorario('05:00'));
  assert.ok(dentroDeHorario('21:59'));
  assert.ok(!dentroDeHorario('22:00'));
});

test('hora de CDMX', () => {
  assert.deepEqual(ahoraCdmx(new Date('2026-12-01T03:30:00Z')), { fecha: '2026-11-30', hora: '21:30' });
});

test('parser de comunicados', () => {
  assert.deepEqual(
    interpretarComunicado('<p>La CAMe <b>mantiene</b>... Se mantiene la Fase I de contingencia ambiental. Mañana no circulan holograma 1 con terminación de placa par.</p>'),
    { estado: 'activa', fase: '1', paridad: 'par' },
  );
  assert.equal(interpretarComunicado('Se activa la Fase II de contingencia ambiental atmosférica').fase, '2');
  assert.equal(interpretarComunicado('Se suspende la contingencia ambiental por ozono').estado, 'suspendida');
  assert.equal(interpretarComunicado('Calidad del aire buena').estado, 'desconocido');
  assert.equal(fechaObjetivo({ fecha: '2026-11-30', hora: '15:00' }), '2026-12-01');
  assert.equal(fechaObjetivo({ fecha: '2026-11-30', hora: '03:00' }), '2026-11-30');
});

test('las reglas por defecto pasan su propia validación', () => {
  assert.deepEqual(validarReglas(structuredClone(R)), JSON.parse(JSON.stringify(R)));
});

test('validación rechaza reglas incompletas', () => {
  const malo = structuredClone(R);
  delete malo.terminaciones[3];
  assert.throws(() => validarReglas(malo), (e) => e instanceof ErrorDominio && e.codigo === 'REGLAS_INVALIDAS' && /terminaciones\.3/.test(e.message));
  assert.throws(() => validarReglas({ ...structuredClone(R), horario: { inicio: '22:00', fin: '05:00' } }), /horario/);
});

test('cambiar reglas cambia el resultado (holograma 0 con restricción entre semana)', () => {
  const reglas = structuredClone(R);
  reglas.hologramas['0'].restringe_entre_semana = true;
  assert.ok(evaluarDia({ reglas, fecha: '2026-11-30', vehiculo: v('ABC1235', '0') }).restringido);
});

test('resumen de la regla', () => {
  assert.match(resumenRegla(R, v('ABC1235', '1')).descripcion, /lunes ni 1\.º y 3\.º sábado/);
  assert.equal(resumenRegla(R, v('ABC1232', '2')).sabados, 'todos los sábados');
  assert.match(resumenRegla(R, v('ABC1232', '00')).descripcion, /circula todos los días/);
});

test('contingencia: restricciones explícitas y fase inválida', () => {
  assert.deepEqual(normalizarRestricciones([{ hologramas: ['1'], terminaciones: [1, 1, 3] }]), [{ hologramas: ['1'], terminaciones: [1, 3] }]);
  assert.throws(() => normalizarRestricciones([]), { codigo: 'RESTRICCIONES_INVALIDAS' });
  assert.throws(() => normalizarRestricciones([{ hologramas: ['9'] }]), { codigo: 'RESTRICCIONES_INVALIDAS' });
  assert.throws(() => normalizarRestricciones([{ hologramas: ['1'], terminaciones: [10] }]), { codigo: 'TERMINACIONES_INVALIDAS' });
  assert.throws(() => restriccionesPorFase('2026-12-01', '3'), { codigo: 'FASE_INVALIDA' });
});
