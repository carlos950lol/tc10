const mysql = require('mysql2/promise');
const {randomBytes} = require('node:crypto');
const {generarCorreoPersonal} = require('../backend/validaciones/personal');

const TEST_STUDENT_PATTERN = 'tc[0-9]|prueba|test';

function databaseConfig() {
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'sistema_academico'
  };
}

async function getCounts(connection) {
  const counts = {};
  for (const table of ['matricula', 'calificacion', 'asistencia', 'promedio']) {
    const [[row]] = await connection.query(`SELECT COUNT(*) AS cantidad FROM \`${table}\``);
    counts[table] = Number(row.cantidad);
  }
  return counts;
}

async function assertNoGeneratedValueCollision(connection, studentId) {
  const studentPhone = `999${String(studentId).padStart(6, '0')}`;
  const guardianDni = `98${String(studentId).padStart(6, '0')}`;
  const [[phoneConflict]] = await connection.query(
    'SELECT COUNT(*) AS cantidad FROM alumno WHERE telefono = ? AND idAlumno <> ?',
    [studentPhone, studentId]
  );
  const [[dniConflict]] = await connection.query(
    'SELECT COUNT(*) AS cantidad FROM apoderado WHERE dni = ? AND idAlumno <> ?',
    [guardianDni, studentId]
  );
  if (Number(phoneConflict.cantidad) || Number(dniConflict.cantidad)) {
    throw new Error(`Hay un teléfono o DNI de prueba en conflicto para el alumno ${studentId}.`);
  }
}

async function completeTestStudent(connection, student) {
  const studentId = Number(student.idAlumno);
  await assertNoGeneratedValueCollision(connection, studentId);
  const phone = `999${String(studentId).padStart(6, '0')}`;
  const guardianDni = `98${String(studentId).padStart(6, '0')}`;
  const guardianEmail = `apoderado.prueba.${String(studentId).padStart(6, '0')}@example.invalid`;
  const sex = studentId % 2 === 0 ? 'F' : 'M';

  await connection.query(
    `UPDATE alumno
     SET telefono = COALESCE(NULLIF(TRIM(telefono), ''), ?),
         sexo = COALESCE(NULLIF(TRIM(sexo), ''), ?),
         procedencia = COALESCE(NULLIF(TRIM(procedencia), ''), ?),
         direccion = COALESCE(NULLIF(TRIM(direccion), ''), ?)
     WHERE idAlumno = ?`,
    [phone, sex, 'Procedencia ficticia de prueba', `Direccion ficticia de prueba ${studentId}`, studentId]
  );
  await connection.query(
    `UPDATE apoderado
     SET dni = COALESCE(NULLIF(TRIM(dni), ''), ?),
         correo = COALESCE(NULLIF(TRIM(correo), ''), ?),
         observaciones = COALESCE(NULLIF(TRIM(observaciones), ''), ?)
     WHERE idAlumno = ?`,
    [
      guardianDni,
      guardianEmail,
      'Datos ficticios de prueba automatizada.',
      studentId
    ]
  );
}

async function emailExists(connection, email) {
  const [rows] = await connection.query(
    `SELECT correo FROM docente WHERE LOWER(correo) = ?
     UNION ALL SELECT correo FROM usuario WHERE LOWER(correo) = ?
     UNION ALL SELECT correo FROM alumno WHERE LOWER(correo) = ?
     LIMIT 1`,
    [email, email, email]
  );
  return rows.length > 0;
}

async function createSecondaryTeacher(connection, sourceTeacher, ordinal) {
  let name;
  let surname;
  let email;
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = randomBytes(3).toString('hex');
    name = 'Docente Secundaria';
    surname = `Perfil ${String(ordinal).padStart(2, '0')}-${suffix}`;
    email = generarCorreoPersonal(name, surname);
    if (email && !(await emailExists(connection, email))) break;
    email = null;
  }
  if (!email) throw new Error('No se pudo generar un correo único para un docente secundario.');

  const [result] = await connection.query(
    `INSERT INTO docente
       (nombre, apellido, nivel, especialidad, correo, telefono, nrcCurso, estado)
     VALUES (?, ?, 'secundaria', ?, ?, NULL, ?, ?)`,
    [name, surname, sourceTeacher.especialidad, email, sourceTeacher.nrcCurso, sourceTeacher.estado]
  );
  return {
    idDocente: Number(result.insertId),
    nombre: name,
    apellido: surname,
    correo: email
  };
}

async function copySecondaryOffers(connection, sourceId, targetId) {
  const [offers] = await connection.query(
    `SELECT nrcCurso, grado, seccion, periodoAcademico, estado
     FROM asignacion_docente
     WHERE idDocente = ? AND nivel = 'secundaria'
     ORDER BY periodoAcademico, grado, seccion`,
    [sourceId]
  );
  if (!offers.length) {
    throw new Error(`El docente ${sourceId} no tiene ofertas secundarias que migrar.`);
  }
  for (const offer of offers) {
    await connection.query(
      `INSERT INTO asignacion_docente
         (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico, estado)
       VALUES (?, ?, 'secundaria', ?, ?, ?, ?)`,
      [targetId, offer.nrcCurso, offer.grado, offer.seccion, offer.periodoAcademico, offer.estado]
    );
  }
}

async function moveSecondaryHistory(connection, sourceId, targetId) {
  for (const table of ['calificacion', 'asistencia', 'promedio']) {
    await connection.query(
      `UPDATE \`${table}\` r
       INNER JOIN matricula m
         ON m.idAlumno = r.idAlumno
        AND m.nrcCurso = r.nrcCurso
        AND m.nivel = 'secundaria'
       INNER JOIN asignacion_docente oldOffer
         ON oldOffer.idAsignacion = m.idAsignacion
        AND oldOffer.idDocente = ?
        AND oldOffer.nivel = 'secundaria'
       SET r.idDocente = ?
       WHERE r.idDocente = ?`,
      [sourceId, targetId, sourceId]
    );
  }
}

async function moveSecondaryEnrollments(connection, sourceId, targetId) {
  const [result] = await connection.query(
    `UPDATE matricula m
     INNER JOIN asignacion_docente oldOffer
       ON oldOffer.idAsignacion = m.idAsignacion
      AND oldOffer.idDocente = ?
      AND oldOffer.nivel = 'secundaria'
     INNER JOIN asignacion_docente newOffer
       ON newOffer.idDocente = ?
      AND newOffer.nrcCurso = oldOffer.nrcCurso
      AND newOffer.nivel = oldOffer.nivel
      AND newOffer.grado = oldOffer.grado
      AND newOffer.seccion = oldOffer.seccion
      AND newOffer.periodoAcademico = oldOffer.periodoAcademico
     SET m.idAsignacion = newOffer.idAsignacion
     WHERE m.nivel = 'secundaria'`,
    [sourceId, targetId]
  );
  return Number(result.affectedRows);
}

async function runMigration() {
  const config = databaseConfig();
  if (config.database !== 'sistema_academico') {
    throw new Error('Esta migración solo puede ejecutarse contra sistema_academico.');
  }

  const connection = await mysql.createConnection(config);
  let transactionOpen = false;
  try {
    const [existingTeachers] = await connection.query(
      'SELECT idDocente, nrcCurso, especialidad, estado FROM docente ORDER BY idDocente'
    );
    if (existingTeachers.length !== 18 ||
        existingTeachers.some((teacher, index) => Number(teacher.idDocente) !== index + 1)) {
      throw new Error('Se esperaban exactamente los 18 docentes actuales con IDs del 1 al 18.');
    }

    const [levelColumn] = await connection.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'docente' AND COLUMN_NAME = 'nivel'`
    );
    if (!levelColumn.length) {
      await connection.query(
        `ALTER TABLE docente
         ADD COLUMN nivel ENUM('primaria', 'secundaria') NULL AFTER apellido`
      );
    }
    const [levels] = await connection.query('SELECT idDocente, nivel FROM docente ORDER BY idDocente');
    if (levels.some(teacher => teacher.nivel && teacher.nivel !== 'primaria')) {
      throw new Error('Los docentes existentes deben estar clasificados como Primaria antes de migrar.');
    }
    await connection.query(`UPDATE docente SET nivel = 'primaria' WHERE nivel IS NULL`);
    await connection.query(
      `ALTER TABLE docente
       MODIFY COLUMN nivel ENUM('primaria', 'secundaria') NOT NULL`
    );

    const [secondaryTeachers] = await connection.query(
      `SELECT idDocente FROM docente WHERE nivel = 'secundaria'`
    );
    if (secondaryTeachers.length) {
      throw new Error('Ya existen docentes de Secundaria; se canceló para evitar duplicados.');
    }
    const [testStudents] = await connection.query(
      `SELECT a.idAlumno
       FROM alumno a
       WHERE LOWER(CONCAT_WS(' ', a.nombre, a.apellido, a.correo)) REGEXP ?
       ORDER BY a.idAlumno`,
      [TEST_STUDENT_PATTERN]
    );
    if (testStudents.length !== 26) {
      throw new Error(`Se esperaban 26 alumnos de prueba identificados; se encontraron ${testStudents.length}.`);
    }
    const [missingGuardians] = await connection.query(
      `SELECT a.idAlumno
       FROM alumno a
       LEFT JOIN apoderado ap ON ap.idAlumno = a.idAlumno
       WHERE LOWER(CONCAT_WS(' ', a.nombre, a.apellido, a.correo)) REGEXP ?
         AND ap.idApoderado IS NULL
       LIMIT 1`,
      [TEST_STUDENT_PATTERN]
    );
    if (missingGuardians.length) {
      throw new Error(`El alumno de prueba ${missingGuardians[0].idAlumno} no tiene apoderado.`);
    }

    const countsBefore = await getCounts(connection);
    await connection.beginTransaction();
    transactionOpen = true;
    const createdTeachers = [];
    let movedEnrollments = 0;

    for (let index = 0; index < existingTeachers.length; index++) {
      const source = existingTeachers[index];
      const target = await createSecondaryTeacher(connection, source, index + 1);
      await copySecondaryOffers(connection, source.idDocente, target.idDocente);
      await moveSecondaryHistory(connection, source.idDocente, target.idDocente);
      movedEnrollments += await moveSecondaryEnrollments(
        connection,
        source.idDocente,
        target.idDocente
      );
      await connection.query(
        `DELETE FROM asignacion_docente
         WHERE idDocente = ? AND nivel = 'secundaria'`,
        [source.idDocente]
      );
      createdTeachers.push(target);
    }

    for (const student of testStudents) {
      await completeTestStudent(connection, student);
    }

    const countsAfter = await getCounts(connection);
    if (JSON.stringify(countsBefore) !== JSON.stringify(countsAfter)) {
      throw new Error('Los totales de matrículas, notas, asistencias o promedios cambiaron.');
    }
    const [[teacherCounts]] = await connection.query(
      `SELECT COUNT(*) AS total,
         SUM(nivel = 'primaria') AS primaria,
         SUM(nivel = 'secundaria') AS secundaria
       FROM docente`
    );
    if (Number(teacherCounts.total) !== 36 ||
        Number(teacherCounts.primaria) !== 18 ||
        Number(teacherCounts.secundaria) !== 18) {
      throw new Error('La clasificación final no contiene 18 docentes por nivel.');
    }
    const [[assignmentMismatch]] = await connection.query(
      `SELECT COUNT(*) AS cantidad
       FROM asignacion_docente ad
       INNER JOIN docente d ON d.idDocente = ad.idDocente
       WHERE ad.nivel <> d.nivel`
    );
    const [[enrollmentMismatch]] = await connection.query(
      `SELECT COUNT(*) AS cantidad
       FROM matricula m
       INNER JOIN asignacion_docente ad ON ad.idAsignacion = m.idAsignacion
       INNER JOIN docente d ON d.idDocente = ad.idDocente
       WHERE m.nivel <> ad.nivel OR ad.nivel <> d.nivel OR m.nrcCurso <> ad.nrcCurso`
    );
    if (Number(assignmentMismatch.cantidad) || Number(enrollmentMismatch.cantidad)) {
      throw new Error('Quedaron ofertas o matrículas asociadas al nivel incorrecto.');
    }
    const [[incompleteTestData]] = await connection.query(
      `SELECT COUNT(*) AS cantidad
       FROM alumno a
       INNER JOIN apoderado ap ON ap.idAlumno = a.idAlumno
       WHERE LOWER(CONCAT_WS(' ', a.nombre, a.apellido, a.correo)) REGEXP ?
         AND (a.telefono IS NULL OR a.sexo IS NULL OR a.procedencia IS NULL
           OR a.direccion IS NULL OR ap.dni IS NULL OR ap.correo IS NULL
           OR ap.observaciones IS NULL)`,
      [TEST_STUDENT_PATTERN]
    );
    if (Number(incompleteTestData.cantidad)) {
      throw new Error('Quedaron campos vacíos en los datos de prueba.');
    }

    await connection.commit();
    transactionOpen = false;
    console.log(JSON.stringify({
      message: 'Migración de niveles docentes completada.',
      docentes: teacherCounts,
      ofertasInconsistentes: Number(assignmentMismatch.cantidad),
      matriculasInconsistentes: Number(enrollmentMismatch.cantidad),
      matriculasActualizadas: movedEnrollments,
      registrosPruebaCompletados: testStudents.length,
      counts: countsAfter,
      nuevosDocentesSecundaria: createdTeachers
    }, null, 2));
  } catch (error) {
    if (transactionOpen) await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

runMigration().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
