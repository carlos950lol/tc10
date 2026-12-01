const MAX_EMAIL_LENGTH = 150;

function generarCorreoConNombreCompleto(nombre, apellido, dominio) {
  const nombreCompleto = `${nombre} ${apellido}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  const usuario = nombreCompleto
    .replace(/[^a-z0-9]+/g, '.')
    .split('.')
    .filter(Boolean)
    .join('.');
  const correo = `${usuario}@${dominio}`;

  if (!usuario || usuario.length > 64 || correo.length > MAX_EMAIL_LENGTH) {
    return null;
  }
  return correo;
}

module.exports = {generarCorreoConNombreCompleto};
