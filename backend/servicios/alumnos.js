const { validarAlumno } = require('../validaciones/alumno');

async function registrarAlumno(pool, alumno, options = {}) {
  const validation = validarAlumno(alumno);
  if (validation.error) return { status: 400, error: validation.error };
  if (typeof options.passwordHash !== 'string' || !options.passwordHash) {
    throw new Error('Se requiere una contraseña temporal cifrada para crear la cuenta del alumno.');
  }

  const data = validation.value;
  const connection = await pool.getConnection();
  try {
    const [existing] = await connection.query(
      `SELECT idAlumno FROM alumno WHERE dni = ?
       UNION ALL
       SELECT idUsuario FROM usuario WHERE dni = ?
       UNION ALL
       SELECT idDocente FROM docente WHERE dni = ?
       LIMIT 1`,
      [data.dni, data.dni, data.dni]
    );
    if (existing.length) {
      return { status: 409, error: 'Ya existe un alumno registrado con ese DNI.' };
    }

    await connection.beginTransaction();
    const [result] = await connection.query(
      `INSERT INTO alumno
        (nombre, apellido, nivel, grado, seccion, dni, correo, telefono, fechaNacimiento, sexo, procedencia, direccion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.nombre,
        data.apellido,
        data.nivel,
        data.grado,
        data.seccion,
        data.dni,
        data.correo || null,
        data.telefono || null,
        data.fechaNacimiento || null,
        data.sexo || null,
        data.procedencia || null,
        data.direccion || null
      ]
    );
    await connection.query(
      `INSERT INTO apoderado (idAlumno, nombre, dni, telefono, correo, observaciones)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        result.insertId,
        data.apoderadoNombre,
        data.apoderadoDni,
        data.apoderadoTelefono,
        alumno.apoderadoCorreo || null,
        alumno.apoderadoObservaciones || null
      ]
    );
    await connection.query(
      `INSERT INTO usuario
         (correo, contrasena, nombre, rol, idAlumno, dni, estado, debeCambiarContrasena)
       VALUES (?, ?, ?, 'student', ?, ?, 'activo', 1)`,
      [data.correo, options.passwordHash, `${data.nombre} ${data.apellido}`, result.insertId, data.dni]
    );
    await connection.query(
      `INSERT IGNORE INTO asignacion_docente
         (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico)
       SELECT d.idDocente, d.nrcCurso, ?, ?, ?, aa.periodoAcademico
       FROM docente d
       CROSS JOIN anio_academico aa
       WHERE d.estado = 'activo' AND aa.estado = 'activo'
         AND d.nivel = ?`,
      [data.nivel, data.grado, data.seccion, data.nivel]
    );
    await connection.commit();
    return {id: result.insertId, correo: data.correo};
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      const message = String(error.message || '');
      const errorDni = /uq_(alumno|usuario)_dni/.test(message);
      const apoderadoDniDuplicado = message.includes('uq_apoderado_dni');
      return {
        status: 409,
        error: errorDni
          ? 'Ya existe un alumno registrado con ese DNI.'
          : apoderadoDniDuplicado
            ? 'El DNI del apoderado ya está registrado.'
            : 'El correo del alumno ya está registrado.'
      };
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { registrarAlumno };
