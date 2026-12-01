const test = require('node:test');
const assert = require('node:assert/strict');
const {calcularEstadoEntrega} = require('./tareas');

const fechaLimite = '2026-12-01';

test('marca como entregada una tarea presentada en la fecha límite o antes', () => {
  assert.equal(calcularEstadoEntrega({
    fechaLimite,
    fechaEntregaReal: fechaLimite,
    fechaActual: '2026-12-04'
  }), 'entregada');
});

test('marca como atrasada una entrega registrada después de la fecha límite', () => {
  assert.equal(calcularEstadoEntrega({
    fechaLimite,
    fechaEntregaReal: '2026-12-02',
    fechaActual: '2026-12-04'
  }), 'atrasada');
});

test('mantiene pendiente una tarea hasta que termina el día límite', () => {
  assert.equal(calcularEstadoEntrega({
    fechaLimite,
    fechaEntregaReal: null,
    fechaActual: fechaLimite
  }), 'pendiente');
});

test('marca como atrasada una tarea sin entrega después de la fecha límite', () => {
  assert.equal(calcularEstadoEntrega({
    fechaLimite,
    fechaEntregaReal: null,
    fechaActual: '2026-12-02'
  }), 'atrasada');
});

test('rechaza fechas inexistentes en lugar de asignar un estado incorrecto', () => {
  assert.throws(() => calcularEstadoEntrega({
    fechaLimite: '2026-02-30',
    fechaEntregaReal: null,
    fechaActual: '2026-12-02'
  }), /fecha límite/);
});
