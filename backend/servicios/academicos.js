const {cumpleEdadEscolar} = require('../validaciones/alumno');

const ESTADOS_ASISTENCIA = new Set(['presente', 'falta', 'tardanza']);

async function listarAsignaciones(pool, session) {
  const [rows] = await pool.query(
    `SELECT ad.idAsignacion, ad.idDocente, ad.nrcCurso, ad.nivel, ad.grado, ad.seccion,
            ad.periodoAcademico, c.nombreCurso
     FROM asignacion_docente ad
     INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
     INNER JOIN docente d
       ON d.idDocente = ad.idDocente AND d.nivel = ad.nivel
     WHERE ad.estado = 'activa'
       AND c.estado = 'activo'
       AND d.estado = 'activo'
       AND (? = 'jefe' OR ad.idDocente = ?)
     ORDER BY ad.periodoAcademico DESC, ad.nivel, ad.grado, ad.seccion, c.nombreCurso`,
    [session.role, session.idDocente || 0]
  );
  return rows;
}

async function obtenerListaAsignacion(pool, session, idAsignacion, fecha) {
  const [rows] = await pool.query(
    `SELECT ad.idAsignacion, ad.nrcCurso, ad.nivel, ad.grado, ad.seccion, ad.periodoAcademico,
            c.nombreCurso, a.idAlumno, a.nombre, a.apellido,
            COALESCE(asx.estado, '') AS estadoAsistencia
     FROM asignacion_docente ad
     INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
     INNER JOIN matricula m
       ON m.nrcCurso = ad.nrcCurso
      AND m.periodoAcademico = ad.periodoAcademico
      AND m.idAsignacion = ad.idAsignacion
      AND m.estado = 'activa'
     INNER JOIN alumno a
       ON a.idAlumno = m.idAlumno
      AND m.nivel = ad.nivel
      AND m.grado = ad.grado
      AND m.seccion = ad.seccion
     LEFT JOIN asistencia asx
       ON asx.idAlumno = a.idAlumno
      AND asx.nrcCurso = ad.nrcCurso
      AND asx.fecha = ?
      AND asx.idDocente = ad.idDocente
      AND asx.periodoAcademico = ad.periodoAcademico
     WHERE ad.idAsignacion = ?
       AND ad.idDocente = ?
       AND ad.estado = 'activa'
     ORDER BY a.apellido, a.nombre`,
    [fecha, idAsignacion, session.idDocente]
  );
  return rows;
}

async function obtenerHistorialAsistencia(pool, session, idAsignacion) {
  const [rows] = await pool.query(
    `SELECT asx.*, a.nombre, a.apellido, c.nombreCurso
     FROM asignacion_docente ad
     INNER JOIN asistencia asx
       ON asx.nrcCurso = ad.nrcCurso
      AND asx.periodoAcademico = ad.periodoAcademico
      AND asx.idDocente = ad.idDocente
     INNER JOIN matricula m
       ON m.idAlumno = asx.idAlumno
      AND m.nrcCurso = ad.nrcCurso
      AND m.periodoAcademico = ad.periodoAcademico
      AND m.nivel = ad.nivel
      AND m.grado = ad.grado
      AND m.seccion = ad.seccion
      AND m.idAsignacion = ad.idAsignacion
     INNER JOIN alumno a
       ON a.idAlumno = asx.idAlumno
     INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
     WHERE ad.idAsignacion = ?
       AND ad.idDocente = ?
       AND ad.estado = 'activa'
     ORDER BY asx.fecha DESC, a.apellido, a.nombre`,
    [idAsignacion, session.idDocente]
  );
  return rows;
}

async function obtenerCalificacionesAsignacion(pool, session, idAsignacion) {
  const [rows] = await pool.query(
    `SELECT m.idAlumno, a.nombre, a.apellido, m.nivel, m.grado, m.seccion,
            c.nrcCurso, c.nombreCurso, ad.periodoAcademico,
            cal.idCalificacion, cal.tipoEvaluacion, cal.nota,
            p.promedio
     FROM asignacion_docente ad
     INNER JOIN matricula m
       ON m.nrcCurso = ad.nrcCurso
      AND m.periodoAcademico = ad.periodoAcademico
      AND m.idAsignacion = ad.idAsignacion
      AND m.estado = 'activa'
     INNER JOIN alumno a
       ON a.idAlumno = m.idAlumno
      AND m.nivel = ad.nivel
      AND m.grado = ad.grado
      AND m.seccion = ad.seccion
     INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
     LEFT JOIN calificacion cal
       ON cal.idAlumno = m.idAlumno
      AND cal.nrcCurso = ad.nrcCurso
      AND cal.idDocente = ad.idDocente
      AND cal.periodoAcademico = ad.periodoAcademico
     LEFT JOIN promedio p
       ON p.idAlumno = m.idAlumno
      AND p.nrcCurso = ad.nrcCurso
      AND p.idDocente = ad.idDocente
      AND p.periodoAcademico = ad.periodoAcademico
     WHERE ad.idAsignacion = ?
       AND ad.idDocente = ?
       AND ad.estado = 'activa'
     ORDER BY a.apellido, a.nombre, cal.fecha, cal.idCalificacion`,
    [idAsignacion, session.idDocente]
  );
  return rows;
}

async function verificarAlumnoAsignado(connection, session, assignment, studentId) {
  const [rows] = await connection.query(
    `SELECT ad.idAsignacion
     FROM asignacion_docente ad
     INNER JOIN matricula m
       ON m.nrcCurso = ad.nrcCurso
      AND m.periodoAcademico = ad.periodoAcademico
      AND m.idAsignacion = ad.idAsignacion
      AND m.estado = 'activa'
     INNER JOIN alumno a
       ON a.idAlumno = m.idAlumno
      AND m.nivel = ad.nivel
      AND m.grado = ad.grado
      AND m.seccion = ad.seccion
     WHERE ad.idAsignacion = ?
       AND ad.idDocente = ?
       AND m.idAlumno = ?
       AND ad.estado = 'activa'
     LIMIT 1`,
    [assignment.idAsignacion, session.idDocente, studentId]
  );
  return rows.length > 0;
}

async function guardarAsistencias(pool, session, data) {
  if (!data || !Number.isInteger(Number(data.idAsignacion)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(data.fecha || '')) ||
      !Array.isArray(data.registros) || !data.registros.length) {
    return {status: 400, error: 'Selecciona una asignación, fecha y al menos un alumno.'};
  }
  const fecha = String(data.fecha);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [assignments] = await connection.query(
      `SELECT idAsignacion, idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico
       FROM asignacion_docente
       WHERE idAsignacion = ? AND idDocente = ? AND estado = 'activa'
       FOR UPDATE`,
      [Number(data.idAsignacion), session.idDocente]
    );
    const assignment = assignments[0];
    if (!assignment) {
      await connection.rollback();
      return {status: 403, error: 'La asignación no pertenece a este docente.'};
    }

    for (const record of data.registros) {
      const studentId = Number(record.idAlumno);
      const status = String(record.estado || '');
      if (!Number.isInteger(studentId) || !ESTADOS_ASISTENCIA.has(status)) {
        await connection.rollback();
        return {status: 400, error: 'Cada alumno debe tener un estado de asistencia válido.'};
      }
      if (!(await verificarAlumnoAsignado(connection, session, assignment, studentId))) {
        await connection.rollback();
        return {status: 403, error: 'El alumno no pertenece a la asignación seleccionada.'};
      }
      const [existing] = await connection.query(
        `SELECT idDocente FROM asistencia
         WHERE idAlumno = ? AND nrcCurso = ? AND fecha = ?
         FOR UPDATE`,
        [studentId, assignment.nrcCurso, fecha]
      );
      if (existing.length && existing[0].idDocente &&
          existing[0].idDocente !== session.idDocente) {
        await connection.rollback();
        return {status: 403, error: 'No puedes modificar la asistencia registrada por otro docente.'};
      }
      await connection.query(
        `INSERT INTO asistencia
           (idAlumno, nrcCurso, fecha, estado, idDocente, periodoAcademico)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           estado = VALUES(estado), idDocente = VALUES(idDocente),
           periodoAcademico = VALUES(periodoAcademico)`,
        [studentId, assignment.nrcCurso, fecha, status, session.idDocente, assignment.periodoAcademico]
      );
    }
    await connection.commit();
    return {guardados: data.registros.length};
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function guardarCalificaciones(pool, session, data) {
  if (!data || !Number.isInteger(Number(data.idAsignacion)) ||
      !Array.isArray(data.registros) || !data.registros.length) {
    return {status: 400, error: 'Selecciona una asignación y al menos una calificación.'};
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [assignments] = await connection.query(
      `SELECT idAsignacion, idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico
       FROM asignacion_docente
       WHERE idAsignacion = ? AND idDocente = ? AND estado = 'activa'
       FOR UPDATE`,
      [Number(data.idAsignacion), session.idDocente]
    );
    const assignment = assignments[0];
    if (!assignment) {
      await connection.rollback();
      return {status: 403, error: 'La asignación no pertenece a este docente.'};
    }
    const updatedAverages = [];
    for (const record of data.registros) {
      const studentId = Number(record.idAlumno);
      const type = String(record.tipoEvaluacion || '').trim();
      const grade = Number(record.nota);
      if (!Number.isInteger(studentId) || !type || type.length > 50 ||
          !Number.isFinite(grade) || grade < 0 || grade > 20) {
        await connection.rollback();
        return {status: 400, error: 'Las notas deben tener un tipo válido y estar entre 0 y 20.'};
      }
      if (!(await verificarAlumnoAsignado(connection, session, assignment, studentId))) {
        await connection.rollback();
        return {status: 403, error: 'El alumno no pertenece a la asignación seleccionada.'};
      }
      const [existing] = await connection.query(
        `SELECT idCalificacion
         FROM calificacion
         WHERE idAlumno = ? AND nrcCurso = ? AND idDocente = ?
           AND periodoAcademico = ? AND tipoEvaluacion = ?
         LIMIT 1 FOR UPDATE`,
        [studentId, assignment.nrcCurso, session.idDocente, assignment.periodoAcademico, type]
      );
      if (existing.length) {
        await connection.query(
          'UPDATE calificacion SET nota = ?, fecha = CURRENT_DATE() WHERE idCalificacion = ?',
          [grade, existing[0].idCalificacion]
        );
      } else {
        await connection.query(
          `INSERT INTO calificacion
             (idAlumno, nrcCurso, tipoEvaluacion, nota, fecha, idDocente, periodoAcademico)
           VALUES (?, ?, ?, ?, CURRENT_DATE(), ?, ?)`,
          [studentId, assignment.nrcCurso, type, grade, session.idDocente, assignment.periodoAcademico]
        );
      }
      const [averageRows] = await connection.query(
        `SELECT ROUND(AVG(nota), 2) AS promedio
         FROM calificacion
         WHERE idAlumno = ? AND nrcCurso = ? AND idDocente = ? AND periodoAcademico = ?`,
        [studentId, assignment.nrcCurso, session.idDocente, assignment.periodoAcademico]
      );
      const average = Number(averageRows[0].promedio);
      await connection.query(
        `INSERT INTO promedio (idAlumno, nrcCurso, idDocente, periodoAcademico, promedio)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE promedio = VALUES(promedio)`,
        [studentId, assignment.nrcCurso, session.idDocente, assignment.periodoAcademico, average]
      );
      updatedAverages.push({idAlumno: studentId, promedio: average});
    }
    await connection.commit();
    return {promedios: updatedAverages};
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function registrarMatricula(pool, data, options = {}) {
  const isSelfEnrollment = options.selfEnrollment === true;
  const studentId = Number(isSelfEnrollment ? options.studentId : data && data.idAlumno);
  let nivel = isSelfEnrollment ? '' : String(data && data.nivel || '');
  let grado = isSelfEnrollment ? 0 : Number(data && data.grado);
  let seccion = isSelfEnrollment ? '' : String(data && data.seccion || '');
  const period = String(data && data.periodoAcademico || '');
  const courses = data && data.cursos;
  const modality = String(data && data.modalidad || 'presencial').trim();
  const maxGrado = nivel === 'primaria' ? 6 : nivel === 'secundaria' ? 5 : 0;
  if (!Number.isInteger(studentId) || studentId <= 0 ||
      (!isSelfEnrollment && (!maxGrado || !Number.isInteger(grado) || grado < 1 ||
        grado > maxGrado || !['A', 'B', 'C'].includes(seccion))) ||
      !/^\d{4}-(I|II)$/.test(period) ||
      !Array.isArray(courses) || !courses.length || modality.length > 30) {
    return {status: 400, error: 'Selecciona alumno, cursos, grado, modalidad y periodo académico válidos.'};
  }
  const courseSelections = courses.map(course => ({
    nrcCurso: Number(course && course.nrcCurso),
    idAsignacion: Number(course && course.idAsignacion)
  }));
  const courseIds = courseSelections.map(course => course.nrcCurso);
  if (courseSelections.some(course =>
      !Number.isInteger(course.nrcCurso) || course.nrcCurso <= 0 ||
      !Number.isInteger(course.idAsignacion) || course.idAsignacion <= 0) ||
      new Set(courseIds).size !== courseIds.length) {
    return {status: 400, error: 'Selecciona una oferta válida para cada curso y no repitas cursos.'};
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [students] = await connection.query(
      `SELECT idAlumno, DATE_FORMAT(fechaNacimiento, '%Y-%m-%d') AS fechaNacimiento,
              nivel, grado, seccion
       FROM alumno WHERE idAlumno = ? FOR UPDATE`,
      [studentId]
    );
    if (!students.length) {
      await connection.rollback();
      return {status: 404, error: 'El alumno seleccionado no existe.'};
    }
    if (isSelfEnrollment) {
      nivel = String(students[0].nivel || '');
      grado = Number(students[0].grado);
      seccion = String(students[0].seccion || '');
      const studentMaxGrade = nivel === 'primaria' ? 6 : nivel === 'secundaria' ? 5 : 0;
      if (!studentMaxGrade || !Number.isInteger(grado) || grado < 1 ||
          grado > studentMaxGrade || !['A', 'B', 'C'].includes(seccion)) {
        await connection.rollback();
        return {status: 400, error: 'Tu nivel, grado o sección no están configurados correctamente.'};
      }
    }
    const [periods] = await connection.query(
      `SELECT periodoAcademico, estado,
              DATE_FORMAT(fechaInicio, '%Y-%m-%d') AS fechaInicio
       FROM anio_academico
       WHERE periodoAcademico = ?${isSelfEnrollment ? " AND estado = 'activo'" : ''}`,
      [period]
    );
    if (!periods.length) {
      await connection.rollback();
      return {status: 400, error: isSelfEnrollment
        ? 'El periodo académico no está activo para matrícula.'
        : 'El periodo académico seleccionado no está registrado.'};
    }
    const academicStart = periods[0].fechaInicio;
    if (!academicStart) {
      await connection.rollback();
      return {status: 400, error: 'Configura la fecha de inicio del periodo antes de matricular alumnos.'};
    }
    if (!cumpleEdadEscolar(
      students[0].fechaNacimiento,
      nivel,
      grado,
      new Date(`${academicStart}T00:00:00`)
    )) {
      await connection.rollback();
      return {status: 400, error: 'La edad del alumno no corresponde al nivel y grado al inicio del periodo.'};
    }
    const [existingPeriodEnrollments] = await connection.query(
      `SELECT nivel, grado, seccion FROM matricula
       WHERE idAlumno = ? AND periodoAcademico = ? AND estado = 'activa'
       FOR UPDATE`,
      [studentId, period]
    );
    if (existingPeriodEnrollments.some(enrollment =>
      enrollment.nivel !== nivel ||
      Number(enrollment.grado) !== grado ||
      enrollment.seccion !== seccion
    )) {
      await connection.rollback();
      return {status: 409, error: 'El alumno ya tiene matrículas activas en otra sección para este periodo.'};
    }
    const courseMarks = courseIds.map(() => '?').join(', ');
    const [registeredCourses] = await connection.query(
      `SELECT nrcCurso FROM curso WHERE nrcCurso IN (${courseMarks})`,
      courseIds
    );
    if (registeredCourses.length !== courseIds.length) {
      await connection.rollback();
      return {status: 400, error: 'Uno o más cursos seleccionados no existen.'};
    }
    const [availableCourses] = await connection.query(
      `SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente
       WHERE nrcCurso IN (${courseMarks})
         AND nivel = ? AND grado = ? AND seccion = ?
         AND periodoAcademico = ? AND estado = 'activa'
         AND EXISTS (
           SELECT 1 FROM curso c
           WHERE c.nrcCurso = asignacion_docente.nrcCurso AND c.estado = 'activo'
         )
         AND EXISTS (
           SELECT 1 FROM docente d
           WHERE d.idDocente = asignacion_docente.idDocente
             AND d.nivel = asignacion_docente.nivel AND d.estado = 'activo'
         )`,
      [...courseIds, nivel, grado, seccion, period]
    );
    const availableOfferingKeys = new Set(availableCourses.map(course =>
      Number(course.idAsignacion)
    ));
    if (courseSelections.some(course =>
        !availableOfferingKeys.has(course.idAsignacion) ||
        !availableCourses.some(offer => Number(offer.idAsignacion) === course.idAsignacion &&
          Number(offer.nrcCurso) === course.nrcCurso))) {
      await connection.rollback();
      return {status: 400, error: 'Uno o más docentes no están asignados a ese curso, sección y periodo.'};
    }

    const [previousEnrollments] = await connection.query(
      `SELECT idMatricula, nrcCurso, estado FROM matricula
       WHERE idAlumno = ? AND periodoAcademico = ? AND nrcCurso IN (${courseMarks})
       FOR UPDATE`,
      [studentId, period, ...courseIds]
    );
    const previousByCourse = new Map(
      previousEnrollments.map(enrollment => [Number(enrollment.nrcCurso), enrollment])
    );
    if (courseIds.some(courseId => previousByCourse.get(courseId)?.estado === 'activa')) {
      await connection.rollback();
      return {status: 409, error: 'El alumno ya tiene matrícula activa en uno de los cursos seleccionados.'};
    }

    if (!isSelfEnrollment && periods[0].estado === 'activo') {
      await connection.query(
        'UPDATE alumno SET nivel = ?, grado = ?, seccion = ? WHERE idAlumno = ?',
        [nivel, grado, seccion, studentId]
      );
    }
    const enrollments = [];
    for (const course of courseSelections) {
      const selectedOffering = availableCourses.find(
        offer => Number(offer.idAsignacion) === course.idAsignacion
      );
      const previous = previousByCourse.get(course.nrcCurso);
      let enrollmentId;
      if (previous) {
        await connection.query(
          `UPDATE matricula
           SET idAsignacion = ?, fecha = CURRENT_DATE(), nivel = ?, grado = ?,
               seccion = ?, estado = 'activa', modalidad = ?
           WHERE idMatricula = ? AND estado = 'retirada'`,
          [course.idAsignacion, nivel, grado, seccion, modality, previous.idMatricula]
        );
        enrollmentId = Number(previous.idMatricula);
      } else {
        const [result] = await connection.query(
          `INSERT INTO matricula
             (idAlumno, nrcCurso, idAsignacion, fecha, periodoAcademico, nivel, grado, seccion, estado, modalidad)
           VALUES (?, ?, ?, CURRENT_DATE(), ?, ?, ?, ?, 'activa', ?)`,
          [studentId, course.nrcCurso, course.idAsignacion, period, nivel, grado, seccion, modality]
        );
        enrollmentId = result.insertId;
      }
      enrollments.push({
        id: enrollmentId, idAlumno: studentId, nrcCurso: course.nrcCurso,
        idAsignacion: course.idAsignacion,
        idDocente: Number(selectedOffering.idDocente),
        nivel, grado, seccion, periodoAcademico: period
      });
    }
    await connection.commit();
    return {
      matriculas: enrollments,
      ubicacionAlumnoActualizada: !isSelfEnrollment && periods[0].estado === 'activo'
    };
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return {status: 409, error: 'El alumno ya tiene matrícula en uno de los cursos y periodos seleccionados.'};
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return {status: 400, error: 'El alumno, curso o la oferta seleccionada no existe.'};
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  listarAsignaciones,
  obtenerListaAsignacion,
  obtenerHistorialAsistencia,
  obtenerCalificacionesAsignacion,
  guardarAsistencias,
  guardarCalificaciones,
  registrarMatricula
};
