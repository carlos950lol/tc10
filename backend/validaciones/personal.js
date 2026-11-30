const {generarCorreoConNombreCompleto} = require('./correo');

const PERSONAL_EMAIL_DOMAIN = 'acadecam.edu.pe';

function generarCorreoPersonal(nombre, apellido) {
  return generarCorreoConNombreCompleto(nombre, apellido, PERSONAL_EMAIL_DOMAIN);
}

module.exports = {generarCorreoPersonal};
