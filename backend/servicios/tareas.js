const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

function fechaISO(value, campo) {
  const fecha = String(value || '');
  if (!FECHA_RE.test(fecha)) throw new TypeError(`Fecha inválida para ${campo}.`);
  const [year, month, day] = fecha.split('-').map(Number);
  const fechaNormalizada = new Date(Date.UTC(year, month - 1, day));
  if (fechaNormalizada.toISOString().slice(0, 10) !== fecha) throw new TypeError(`Fecha inválida para ${campo}.`);
  return fecha;
}

function calcularEstadoEntrega({fechaLimite, fechaEntregaReal, fechaActual}) {
  const limite = fechaISO(fechaLimite, 'fecha límite');
  const hoy = fechaISO(fechaActual, 'fecha actual');
  if (fechaEntregaReal) {
    return fechaISO(fechaEntregaReal, 'fecha de entrega') <= limite ? 'entregada' : 'atrasada';
  }
  return hoy > limite ? 'atrasada' : 'pendiente';
}

module.exports = {calcularEstadoEntrega};
