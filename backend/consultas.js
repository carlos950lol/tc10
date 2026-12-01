const mysql = require('mysql2/promise');
const {calcularEstadoEntrega} = require('./servicios/tareas');
const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'sistema_academico',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});

function mismaUbicacion(a, b) {
  return a.nivel === b.nivel && Number(a.grado) === Number(b.grado) && a.seccion === b.seccion;
}

function etiquetaSeccion(alumno) {
  if (!alumno.nivel || !alumno.grado || !alumno.seccion) return 'Sin sección';
  const nivel = alumno.nivel === 'primaria' ? 'Primaria' : 'Secundaria';
  return `${nivel} ${alumno.grado}° ${alumno.seccion}`;
}

function codigoSeccion(alumno) {
  if (!alumno.nivel || !alumno.grado || !alumno.seccion) return '';
  return `${alumno.nivel}:${alumno.grado}:${alumno.seccion}`;
}

async function obtenerDatosDashboard(session = {}) {
  const [alumnosRows] = await pool.query(`
    SELECT a.*,
      DATE_FORMAT(a.fechaNacimiento, '%Y-%m-%d') AS fechaNacimientoFormulario,
      apo.nombre AS apoderadoNombre,
      apo.dni AS apoderadoDni,
      apo.telefono AS apoderadoTelefono,
      apo.correo AS apoderadoCorreo,
      apo.observaciones AS apoderadoObservaciones,
      COALESCE(cal.promedio, 0) AS promedio,
      COALESCE(asi.asistencia, 0) AS asistencia
    FROM alumno a
    LEFT JOIN apoderado apo ON apo.idAlumno = a.idAlumno
    LEFT JOIN (
      SELECT idAlumno, ROUND(AVG(nota), 1) AS promedio
      FROM calificacion GROUP BY idAlumno
    ) cal ON cal.idAlumno = a.idAlumno
    LEFT JOIN (
      SELECT idAlumno,
        ROUND(100 * SUM(CASE WHEN estado IN ('presente', 'tardanza') THEN 1 ELSE 0 END) / COUNT(*), 0) AS asistencia
      FROM asistencia GROUP BY idAlumno
    ) asi ON asi.idAlumno = a.idAlumno
    ORDER BY a.idAlumno
  `);
  const [docentesRows] = await pool.query('SELECT * FROM docente ORDER BY idDocente');
  const [registradoresRows] = session.role === 'jefe'
    ? await pool.query(
      `      SELECT idUsuario, correo, nombre, dni, telefono
       FROM usuario
       WHERE rol = 'registrador'
       ORDER BY idUsuario`
    )
    : [[]];
  const [calificacionesRows] = await pool.query(`
    SELECT cal.*, a.nombre, a.apellido, c.nombreCurso
    FROM calificacion cal
    INNER JOIN alumno a ON a.idAlumno = cal.idAlumno
    INNER JOIN curso c ON c.nrcCurso = cal.nrcCurso
    ORDER BY cal.idAlumno, cal.fecha, cal.idCalificacion
  `);
  const [asistenciasRows] = await pool.query('SELECT * FROM asistencia ORDER BY fecha DESC, idAsistencia DESC');
  const [matriculasRows] = await pool.query(`
    SELECT m.*, CONCAT(a.nombre, ' ', a.apellido) AS nombreAlumno, c.nombreCurso,
      CONCAT(d.nombre, ' ', d.apellido) AS nombreDocente
    FROM matricula m
    INNER JOIN alumno a ON a.idAlumno = m.idAlumno
    INNER JOIN curso c ON c.nrcCurso = m.nrcCurso
    INNER JOIN asignacion_docente ad ON ad.idAsignacion = m.idAsignacion
    INNER JOIN docente d ON d.idDocente = ad.idDocente
    ORDER BY m.idMatricula DESC
  `);
  const [reclamosRows] = await pool.query(`
    SELECT r.*, CONCAT(a.nombre, ' ', a.apellido) AS nombreAlumno
    FROM reclamo r INNER JOIN alumno a ON a.idAlumno = r.idAlumno ORDER BY r.idReclamo DESC
  `);
  let alumnos = alumnosRows;
  let docentes = docentesRows;
  let calificaciones = calificacionesRows;
  let asistencias = asistenciasRows;
  let matriculas = matriculasRows;
  let reclamos = reclamosRows;
  let companeros = [];
  let teacherAssignments = [];
  if (session.role === 'teacher') {
    const [assignments] = await pool.query(
      `SELECT idAsignacion, idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico
       FROM asignacion_docente
       WHERE idDocente = ? AND estado = 'activa'`,
      [session.idDocente]
    );
    teacherAssignments = assignments;
    const assignedStudentIds = new Set();
    teacherAssignments.forEach(assignment => {
      matriculasRows.forEach(enrollment => {
        const student = alumnosRows.find(item => item.idAlumno === enrollment.idAlumno);
        if (enrollment.nrcCurso === assignment.nrcCurso &&
            enrollment.periodoAcademico === assignment.periodoAcademico &&
            enrollment.idAsignacion === assignment.idAsignacion &&
            enrollment.estado === 'activa' && mismaUbicacion(enrollment, assignment) && student) {
          assignedStudentIds.add(student.idAlumno);
        }
      });
    });
    const belongsToTeacher = item => teacherAssignments.some(assignment =>
      assignment.nrcCurso === item.nrcCurso &&
      assignment.periodoAcademico === item.periodoAcademico &&
      item.idDocente === assignment.idDocente &&
      (item.idDocente == null || item.idDocente === session.idDocente) &&
      matriculasRows.some(enrollment =>
        enrollment.idAlumno === item.idAlumno &&
        enrollment.nrcCurso === assignment.nrcCurso &&
        enrollment.periodoAcademico === assignment.periodoAcademico &&
        enrollment.idAsignacion === assignment.idAsignacion &&
        mismaUbicacion(enrollment, assignment)
      )
    );
    alumnos = alumnosRows.filter(student => assignedStudentIds.has(student.idAlumno));
    docentes = docentesRows.filter(docente => docente.idDocente === session.idDocente);
    matriculas = matriculasRows.filter(enrollment =>
      assignedStudentIds.has(enrollment.idAlumno) &&
      teacherAssignments.some(assignment =>
        assignment.nrcCurso === enrollment.nrcCurso &&
        assignment.periodoAcademico === enrollment.periodoAcademico &&
        assignment.idAsignacion === enrollment.idAsignacion &&
        mismaUbicacion(assignment, enrollment)
      )
    );
    calificaciones = calificacionesRows.filter(belongsToTeacher);
    asistencias = asistenciasRows.filter(belongsToTeacher);
    reclamos = reclamosRows.filter(reclamo => assignedStudentIds.has(reclamo.idAlumno));
  } else if (session.role === 'student') {
    const studentId = Number(session.idAlumno);
    alumnos = alumnosRows.filter(student => student.idAlumno === studentId);
    const profile = alumnos[0];
    if (profile) {
      companeros = alumnosRows
        .filter(student =>
          mismaUbicacion(student, profile) && (!student.estado || student.estado === 'activo')
        )
        .map(({idAlumno, nombre, apellido, nivel, grado, seccion}) =>
          ({idAlumno, nombre, apellido, nivel, grado, seccion})
        );
    }
    docentes = [];
    matriculas = matriculasRows.filter(enrollment => enrollment.idAlumno === studentId);
    calificaciones = calificacionesRows.filter(grade => grade.idAlumno === studentId);
    asistencias = asistenciasRows.filter(record => record.idAlumno === studentId);
    reclamos = reclamosRows.filter(record => record.idAlumno === studentId);
  } else if (session.role === 'registrador') {
    docentes = docentesRows;
    calificaciones = [];
    asistencias = [];
    matriculas = [];
    reclamos = [];
  }
  let tareas = [];
  if (session.role === 'teacher') {
    [tareas] = await pool.query(
      `SELECT t.*, DATE_FORMAT(t.fechaEntrega, '%Y-%m-%d') AS fechaLimite,
              DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS fechaActual,
              ad.periodoAcademico, ad.nivel, ad.grado, ad.seccion,
              c.nombreCurso AS materia, 'pendiente' AS estadoAlumno
       FROM tarea t
       INNER JOIN asignacion_docente ad ON ad.idAsignacion = t.idAsignacion
       INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
       WHERE ad.idDocente = ? AND ad.estado = 'activa'
       ORDER BY t.fechaEntrega, t.idTarea`,
      [session.idDocente]
    );
  } else if (session.role === 'student') {
    [tareas] = await pool.query(
      `SELECT t.*, DATE_FORMAT(t.fechaEntrega, '%Y-%m-%d') AS fechaLimite,
              DATE_FORMAT(et.fechaEntregaReal, '%Y-%m-%d') AS fechaEntregaRealDia,
              DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS fechaActual,
              ad.periodoAcademico, ad.nivel, ad.grado, ad.seccion,
              c.nombreCurso AS materia, et.fechaEntregaReal
       FROM matricula m
       INNER JOIN asignacion_docente ad
         ON ad.idAsignacion = m.idAsignacion AND ad.estado = 'activa'
       INNER JOIN tarea t ON t.idAsignacion = ad.idAsignacion
       INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso
       LEFT JOIN entrega_tarea et
         ON et.idTarea = t.idTarea AND et.idAlumno = m.idAlumno
       WHERE m.idAlumno = ? AND m.estado = 'activa'
       ORDER BY t.fechaEntrega, t.idTarea`,
      [session.idAlumno]
    );
    tareas = tareas.map(tarea => ({
      ...tarea,
      estadoAlumno: calcularEstadoEntrega({
        fechaLimite: tarea.fechaLimite,
        fechaEntregaReal: tarea.fechaEntregaRealDia,
        fechaActual: tarea.fechaActual
      })
    }));
  }

  let taskCountsByStudent = new Map();
  if (session.role === 'teacher') {
    const [taskCounts] = await pool.query(
      `SELECT m.idAlumno, COUNT(*) AS pendientes
       FROM matricula m
       INNER JOIN asignacion_docente ad
         ON ad.idAsignacion = m.idAsignacion AND ad.estado = 'activa'
       INNER JOIN tarea t ON t.idAsignacion = ad.idAsignacion
       LEFT JOIN entrega_tarea et
         ON et.idTarea = t.idTarea AND et.idAlumno = m.idAlumno
       WHERE m.estado = 'activa' AND ad.idDocente = ?
         AND (et.fechaEntregaReal IS NULL OR et.fechaEntregaReal > t.fechaEntrega)
       GROUP BY m.idAlumno`,
      [session.idDocente]
    );
    taskCountsByStudent = new Map(taskCounts.map(row=>[row.idAlumno,Number(row.pendientes)]));
  }

  const porAlumno = new Map();
  calificaciones.forEach(cal => {
    if (!porAlumno.has(cal.idAlumno)) porAlumno.set(cal.idAlumno, []);
    porAlumno.get(cal.idAlumno).push(cal);
  });
  const gradesTeacher = (session.role === 'teacher' ? alumnos : []).map(alumno => {
    const notas = porAlumno.get(alumno.idAlumno) || [];
    return {
      id: alumno.idAlumno, name: `${alumno.nombre} ${alumno.apellido}`,
      initials: `${alumno.nombre[0]}${alumno.apellido[0]}`.toUpperCase(),
      section: etiquetaSeccion(alumno),
      sectionCode: codigoSeccion(alumno),
      nivel: alumno.nivel, grado: alumno.grado, seccion: alumno.seccion,
      e1: notas[0]?.nota ?? null, e2: notas[1]?.nota ?? null,
      tarea: notas[2]?.nota ?? null, proyecto: notas[3]?.nota ?? null
    };
  });
  const gradesStudent = calificaciones.filter(cal => cal.idAlumno === Number(session.idAlumno)).map(cal => ({
    id: cal.idCalificacion,
    subject: cal.nombreCurso,
    teacher: 'Docente asignado',
    evaluation: cal.tipoEvaluacion,
    grade: Number(cal.nota),
    period: cal.periodoAcademico,
    date: cal.fecha
  }));
  const students = alumnos.map(alumno => {
    const promedio = Number(alumno.promedio) || 0;
    const asistencia = Number(alumno.asistencia) || 0;
    return {
      ...gradesTeacher.find(item => item.id === alumno.idAlumno),
      id: alumno.idAlumno,
      idAlumno: alumno.idAlumno,
      name: `${alumno.nombre} ${alumno.apellido}`,
      initials: `${alumno.nombre[0]}${alumno.apellido[0]}`.toUpperCase(),
      section: etiquetaSeccion(alumno),
      sectionCode: codigoSeccion(alumno),
      nivel: alumno.nivel, grado: alumno.grado, seccion: alumno.seccion,
      avg: promedio, att: asistencia,
      pending: session.role === 'teacher'
        ?taskCountsByStudent.get(alumno.idAlumno)||0
        :session.role === 'student'
          ?tareas.filter(tarea=>['pendiente','atrasada'].includes(tarea.estadoAlumno)).length
          :0,
      status: promedio >= 18 ? 'Excelente' : promedio >= 16 ? 'Bien' : promedio >= 12 ? 'Regular' : 'En riesgo',
      parentPhone: alumno.apoderadoTelefono || ''
    };
  });
  const tareasPendientes = tareas.filter(tarea =>
    ['pendiente', 'atrasada'].includes(tarea.estadoAlumno || tarea.estado)
  ).length;
  const asistenciaPromedio = alumnos.length ? Math.round(alumnos.reduce((total, alumno) => total + Number(alumno.asistencia || 0), 0) / alumnos.length) : 0;

  return {
    students, gradesTeacher, gradesStudent, tasks: tareas, companeros,
    stats: { alumnos: alumnos.length, asistencia: asistenciaPromedio, tareas: tareasPendientes, riesgo: students.filter(s => s.status === 'En riesgo').length },
    matriculas, reclamos, asistencias, alumnos, docentes,
    registradores: registradoresRows
  };
}

function mysqlUnavailable(error) {
  if (!error) return false;
  const message = String(error.message || '').toLowerCase();
  const codes = new Set([
    'ecconnrefused', 'er_bad_db_error', 'er_access_denied_error',
    'protocol_connection_lost', 'connection_lost', 'econnreset'
  ]);
  return codes.has(String(error.code || '').toLowerCase()) || /connect|mysql|database/i.test(message);
}

module.exports = { pool, obtenerDatosDashboard, mysqlUnavailable };
