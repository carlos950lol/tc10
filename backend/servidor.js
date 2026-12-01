const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { randomBytes, scrypt, timingSafeEqual } = require('crypto');
const { promisify } = require('util');
const { pool, obtenerDatosDashboard, mysqlUnavailable } = require('./consultas');
const { registrarAlumno } = require('./servicios/alumnos');
const {generarCorreoPersonal} = require('./validaciones/personal');
const {calcularEstadoEntrega} = require('./servicios/tareas');
const {
  listarAsignaciones,
  obtenerListaAsignacion,
  obtenerHistorialAsistencia,
  obtenerCalificacionesAsignacion,
  guardarAsistencias,
  guardarCalificaciones,
  registrarMatricula
} = require('./servicios/academicos');
const scryptAsync = promisify(scrypt);

const PORT = Number(process.env.API_PORT || 3001);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const VIEWS_DIR = path.join(PROJECT_ROOT, 'frontend', 'views');
const SCREEN_NAMES = [
  'dashboard', 'calificaciones', 'asistencia', 'tareas', 'alumnos', 'horario',
  'avisos', 'mensajes', 'perfil', 'seccion', 'reclamo', 'registro', 'matricula'
];
const MODAL_GROUP_NAMES = [
  'shared', 'matricula', 'reclamo', 'tareas', 'alumnos', 'calificaciones'
];
const SESSION_COOKIE = 'academia_session';
const SESSION_TTL = 8 * 60 * 60 * 1000;
const sessions = new Map();

function preferredCompression(req) {
  const encodings = new Map((req.headers['accept-encoding'] || '').toLowerCase().split(',').map(value => {
    const [encoding, ...parameters] = value.trim().split(';');
    const qualityParameter = parameters.find(parameter => parameter.trim().startsWith('q='));
    const quality = qualityParameter ? Number.parseFloat(qualityParameter.trim().slice(2)) : 1;
    return [encoding, Number.isFinite(quality) ? quality : 0];
  }));
  const quality = encoding => encodings.has(encoding)
    ? encodings.get(encoding)
    : (encodings.get('*') || 0);
  return [
    {encoding: 'br', quality: quality('br')},
    {encoding: 'gzip', quality: quality('gzip')}
  ].filter(option => option.quality > 0)
    .sort((left, right) => right.quality - left.quality)[0]?.encoding || null;
}

function sendCompressed(req, res, status, headers, content, compressible = true) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const encoding = compressible && bytes.length >= 1024 ? preferredCompression(req) : null;
  const responseHeaders = {...headers, Vary: 'Accept-Encoding'};
  if (!encoding) {
    res.writeHead(status, responseHeaders);
    res.end(bytes);
    return;
  }
  const compressed = encoding === 'br'
    ? zlib.brotliCompressSync(bytes)
    : zlib.gzipSync(bytes);
  res.writeHead(status, {...responseHeaders, 'Content-Encoding': encoding});
  res.end(compressed);
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    ...headers
  });
  res.end(JSON.stringify(body));
}
function sessionToken(req) {
  const cookie = (req.headers.cookie || '').split(';').map(value => value.trim())
    .find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.slice(SESSION_COOKIE.length + 1) : '';
}
function getSession(req) {
  const token = sessionToken(req);
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (token) sessions.delete(token);
    return null;
  }
  return session;
}
async function serveDashboard(req, res) {
  try {
    const contenido = await fs.promises.readFile(path.join(VIEWS_DIR, 'dashboard.html'), 'utf8');
    const login = contenido
      .replace(/<!-- SCREEN:[a-z]+ -->/g, '')
      .replace('<!-- MODALS -->', '');
    sendCompressed(req, res, 200, {'Content-Type': 'text/html; charset=utf-8'}, login);
  } catch (error) {
    console.error('No se pudo cargar la pantalla de acceso:', error);
    json(res, 500, {error: 'No se pudo cargar la pantalla de acceso'});
  }
}
async function servePortalFragments(req, res) {
  try {
    const fragments = await Promise.all([
      ...SCREEN_NAMES.map(name => fs.promises.readFile(path.join(VIEWS_DIR, 'screens', `${name}.html`), 'utf8')),
      ...MODAL_GROUP_NAMES.map(name => fs.promises.readFile(path.join(VIEWS_DIR, 'modals', `${name}.html`), 'utf8'))
    ]);
    const screens = fragments.slice(0, SCREEN_NAMES.length).join('\n');
    const modals = fragments.slice(SCREEN_NAMES.length).join('\n');
    const contenido = `<div id="portal-screen-fragments">${screens}</div><div id="portal-modal-fragments">${modals}</div>`;
    sendCompressed(req, res, 200, {'Content-Type': 'text/html; charset=utf-8'}, contenido);
  } catch (error) {
    console.error('No se pudieron cargar las pantallas del portal:', error);
    json(res, 500, {error: 'No se pudieron cargar las pantallas del portal'});
  }
}
function serveAsset(req, res, pathname) {
  const relativePath = pathname.replace(/^\/+/, '');
  const directorioPublico = path.join(PROJECT_ROOT, 'frontend', 'public');
  const archivo = path.normalize(path.join(directorioPublico, relativePath));
  if (!archivo.startsWith(directorioPublico + path.sep)) return json(res, 403, {error: 'Archivo no permitido'});
  const extension = path.extname(archivo).toLowerCase();
  const tipos = {
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.txt': 'text/plain; charset=utf-8'
  };
  const tipo = tipos[extension];
  if (!tipo) return json(res, 404, {error: 'Recurso no encontrado'});
  fs.readFile(archivo, (error, contenido) => {
    if (error) return json(res, 404, {error: 'Recurso no encontrado'});
    const cacheControl = extension === '.jpg' || extension === '.png'
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
    sendCompressed(req, res, 200, {'Content-Type': tipo, 'Cache-Control': cacheControl},
      contenido, extension === '.css' || extension === '.js');
  });
}
function body(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (error) { reject(error); } });
    req.on('error', reject);
  });
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    const supplied = Buffer.from(String(password));
    const existing = Buffer.from(String(stored || ''));
    return supplied.length === existing.length && timingSafeEqual(supplied, existing);
  }
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = await scryptAsync(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}
function publicUser(user) {
  return {
    id: user.idUsuario,
    email: user.correo,
    name: user.nombre,
    role: user.rol,
    idAlumno: user.idAlumno,
    idDocente: user.idDocente,
    mustChangePassword: Boolean(user.debeCambiarContrasena)
  };
}
function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
async function hashLegacyPasswords() {
  const [accounts] = await pool.query(
    "SELECT idUsuario, contrasena FROM usuario WHERE contrasena NOT LIKE 'scrypt$%'"
  );
  for (const account of accounts) {
    await pool.query(
      'UPDATE usuario SET contrasena = ? WHERE idUsuario = ? AND contrasena = ?',
      [await hashPassword(String(account.contrasena)), account.idUsuario, account.contrasena]
    );
  }
}

async function request(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS'});
    return res.end();
  }
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if ((url.pathname === '/' || url.pathname === '/dashboard.html') && req.method === 'GET') {
      return serveDashboard(req, res);
    }
    if (url.pathname === '/portal-fragments.html' && req.method === 'GET') {
      return servePortalFragments(req, res);
    }
    if ((url.pathname === '/robots.txt' || url.pathname.startsWith('/css/') ||
         url.pathname.startsWith('/js/') || url.pathname.startsWith('/images/')) && req.method === 'GET') {
      return serveAsset(req, res, url.pathname);
    }
    if (url.pathname === '/api/salud' && req.method === 'GET') {
      try {
        const [rows] = await pool.query('SELECT 1 AS conectado');
        return json(res, 200, {ok: true, mysql: rows[0].conectado === 1, baseDatos: process.env.MYSQL_DATABASE || 'sistema_academico'});
      } catch (error) {
        return json(res, 200, {
          ok: true,
          mysql: false,
          baseDatos: process.env.MYSQL_DATABASE || 'sistema_academico',
          fallback: true,
          mensaje: 'MySQL no disponible; el dashboard continua en modo local.'
        });
      }
    }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      const credentials = await body(req);
      const email = String(credentials.email || '').trim().toLowerCase();
      const role = String(credentials.role || '');
      const [users] = await pool.query(
        `SELECT idUsuario, correo, contrasena, nombre, rol, idAlumno, idDocente,
                debeCambiarContrasena
         FROM usuario
         WHERE LOWER(correo) = ? AND rol = ? AND estado = 'activo'
         LIMIT 1`,
        [email, role]
      );
      const user = users[0];
      if (!user || !(await verifyPassword(String(credentials.password || ''), user.contrasena))) {
        return json(res, 401, {ok: false, error: 'Credenciales incorrectas.'});
      }
      if (!String(user.contrasena).startsWith('scrypt$')) {
        await pool.query('UPDATE usuario SET contrasena = ? WHERE idUsuario = ?', [
          await hashPassword(String(credentials.password)),
          user.idUsuario
        ]);
      }

      const now = Date.now();
      for (const [token, session] of sessions) {
        if (session.expiresAt <= now) sessions.delete(token);
      }
      const token = randomBytes(32).toString('hex');
      sessions.set(token, {
        role: user.rol, idUsuario: user.idUsuario, idAlumno: user.idAlumno,
        idDocente: user.idDocente,
        mustChangePassword: Boolean(user.debeCambiarContrasena),
        expiresAt: now + SESSION_TTL
      });
      return json(res, 200, {ok: true, user: publicUser(user)}, {
        'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL / 1000}`
      });
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      sessions.delete(sessionToken(req));
      return json(res, 200, {ok: true}, {
        'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`
      });
    }
    const session = getSession(req);
    if (url.pathname.startsWith('/api/') && !session) {
      return json(res, 401, {error: 'Se requiere iniciar sesión.'});
    }
    if (url.pathname === '/api/cambiar-contrasena' && req.method === 'POST') {
      const credentials = await body(req);
      const password = String(credentials.password || '');
      if (password.length < 10 || password.length > 128) {
        return json(res, 400, {error: 'La contraseña debe tener entre 10 y 128 caracteres.'});
      }
      if (!session.mustChangePassword) {
        const [accounts] = await pool.query(
          'SELECT contrasena FROM usuario WHERE idUsuario = ? AND estado = \'activo\'',
          [session.idUsuario]
        );
        if (!accounts.length || !(await verifyPassword(
          String(credentials.currentPassword || ''),
          accounts[0].contrasena
        ))) {
          return json(res, 401, {error: 'La contraseña actual es incorrecta.'});
        }
      }
      await pool.query(
        'UPDATE usuario SET contrasena = ?, debeCambiarContrasena = 0 WHERE idUsuario = ?',
        [await hashPassword(password), session.idUsuario]
      );
      session.mustChangePassword = false;
      return json(res, 200, {ok: true, mensaje: 'Contraseña actualizada.'});
    }
    if (session.mustChangePassword) {
      return json(res, 403, {error: 'Debes cambiar tu contraseña antes de continuar.', mustChangePassword: true});
    }
    if (url.pathname === '/api/dashboard' && req.method === 'GET') {
      try {
        return json(res, 200, await obtenerDatosDashboard(session));
      } catch (error) {
        if (mysqlUnavailable(error)) {
          return json(res, 503, {error: 'Base de datos no disponible.'});
        }
        throw error;
      }
    }
    if (url.pathname === '/api/reclamo' && req.method === 'POST') {
      if (session.role !== 'student') {
        return json(res, 403, {error: 'Solo los alumnos pueden registrar reclamos.'});
      }
      const data = await body(req);
      const motivo = String(data.motivo || '').trim();
      const tipo = String(data.tipo || '');
      const descripcion = String(data.descripcion || '').trim();
      const prioridad = String(data.prioridad || 'normal');
      if (!motivo || motivo.length > 150 || descripcion.length > 500 ||
          !['calificacion', 'asistencia', 'trato', 'administrativo', 'otro'].includes(tipo) ||
          !['normal', 'alta', 'urgente'].includes(prioridad)) {
        return json(res, 400, {error: 'Completa un asunto, tipo, prioridad y descripción válidos.'});
      }
      const [result] = await pool.query(
        `INSERT INTO reclamo (idAlumno, fecha, motivo, tipo, descripcion, estado, prioridad)
         VALUES (?, CURDATE(), ?, ?, ?, 'pendiente', ?)`,
        [session.idAlumno, motivo, tipo, descripcion, prioridad]
      );
      return json(res, 201, {
        id: result.insertId,
        motivo,
        tipo,
        descripcion,
        prioridad,
        fecha: new Date().toISOString().slice(0, 10),
        estado: 'pendiente'
      });
    }
    const claimMatch = /^\/api\/reclamo\/(\d+)$/.exec(url.pathname);
    if (claimMatch && req.method === 'PUT') {
      if (!['jefe', 'teacher'].includes(session.role)) {
        return json(res, 403, {error: 'Tu rol no puede gestionar reclamos.'});
      }
      const claimId = Number(claimMatch[1]);
      const [claims] = await pool.query(
        `SELECT r.estado
         FROM reclamo r
         WHERE r.idReclamo = ?
           AND (? = 'jefe' OR EXISTS (
             SELECT 1
             FROM matricula m
             INNER JOIN asignacion_docente ad
               ON ad.idAsignacion = m.idAsignacion AND ad.estado = 'activa'
             WHERE m.idAlumno = r.idAlumno AND m.estado = 'activa'
               AND ad.idDocente = ?
           ))`,
        [claimId, session.role, session.idDocente]
      );
      if (!claims.length) return json(res, 404, {error: 'No se encontró el reclamo en tu ámbito de atención.'});
      const nextState = claims[0].estado === 'pendiente'
        ? 'en_revision'
        : claims[0].estado === 'en_revision' ? 'atendido' : null;
      if (!nextState) return json(res, 409, {error: 'El reclamo ya está resuelto.'});
      const [result] = await pool.query(
        `UPDATE reclamo
         SET estado = ?, fechaAtencion = CASE WHEN ? = 'atendido' THEN CURDATE() ELSE fechaAtencion END
         WHERE idReclamo = ? AND estado = ?`,
        [nextState, nextState, claimId, claims[0].estado]
      );
      if (!result.affectedRows) return json(res, 409, {error: 'El reclamo cambió; actualiza la lista e inténtalo de nuevo.'});
      return json(res, 200, {id: claimId, estado: nextState});
    }
    if (url.pathname === '/api/tarea' && req.method === 'POST') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo el maestro puede publicar tareas.'});
      const data = await body(req);
      const titulo = String(data.titulo || '').trim();
      const tipo = String(data.tipo || 'Tarea').trim();
      const descripcion = String(data.descripcion || '').trim();
      const idAsignacion = Number(data.idAsignacion);
      const fechaEntrega = String(data.fechaEntrega || '');
      const fechaParts = fechaEntrega.split('-').map(Number);
      const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fechaEntrega) &&
        fechaParts.length === 3 &&
        new Date(Date.UTC(fechaParts[0], fechaParts[1] - 1, fechaParts[2])).toISOString().slice(0, 10) === fechaEntrega;
      if (!titulo || titulo.length > 180 || !['Tarea', 'Examen', 'Proyecto', 'Exposicion'].includes(tipo) ||
          !Number.isInteger(idAsignacion) || idAsignacion <= 0 || !fechaValida || descripcion.length > 2000) {
        return json(res, 400, {error: 'Completa el título, tipo, año/sección y una fecha límite válida.'});
      }
      const [assignments] = await pool.query(
        `SELECT idAsignacion, nrcCurso FROM asignacion_docente
         WHERE idAsignacion = ? AND idDocente = ? AND estado = 'activa'`,
        [idAsignacion, session.idDocente]
      );
      if (!assignments.length) return json(res, 404, {error: 'No se encontró una asignación académica propia activa.'});
      const [result] = await pool.query(
        `INSERT INTO tarea
           (titulo, nrcCurso, idAsignacion, fechaAsignacion, fechaEntrega, tipo, estado, descripcion)
         VALUES (?, ?, ?, CURDATE(), ?, ?, 'pendiente', ?)`,
        [titulo, assignments[0].nrcCurso, idAsignacion, fechaEntrega, tipo, descripcion || null]
      );
      return json(res, 201, {id: result.insertId, mensaje: 'Tarea publicada.'});
    }
    const taskAction = /^\/api\/tarea\/(\d+)\/(entregas|entrega)$/.exec(url.pathname);
    if (taskAction && taskAction[2] === 'entregas' && req.method === 'GET') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo el maestro puede consultar las entregas.'});
      const [tasks] = await pool.query(
        `SELECT t.idTarea, t.titulo, t.fechaEntrega,
                DATE_FORMAT(t.fechaEntrega, '%Y-%m-%d') AS fechaLimite,
                DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS fechaActual,
                ad.idAsignacion
         FROM tarea t
         INNER JOIN asignacion_docente ad ON ad.idAsignacion = t.idAsignacion
         WHERE t.idTarea = ? AND ad.idDocente = ? AND ad.estado = 'activa'`,
        [Number(taskAction[1]), session.idDocente]
      );
      if (!tasks.length) return json(res, 404, {error: 'No se encontró la tarea en tus asignaciones.'});
      const [students] = await pool.query(
        `SELECT a.idAlumno, a.nombre, a.apellido, et.fechaEntregaReal,
                DATE_FORMAT(t.fechaEntrega, '%Y-%m-%d') AS fechaLimite,
                DATE_FORMAT(et.fechaEntregaReal, '%Y-%m-%d') AS fechaEntregaRealDia,
                DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS fechaActual
         FROM tarea t
         INNER JOIN matricula m
           ON m.idAsignacion = t.idAsignacion AND m.estado = 'activa'
         INNER JOIN alumno a ON a.idAlumno = m.idAlumno
         LEFT JOIN entrega_tarea et
           ON et.idTarea = t.idTarea AND et.idAlumno = m.idAlumno
         WHERE t.idTarea = ?
         ORDER BY a.apellido, a.nombre`,
        [Number(taskAction[1])]
      );
      return json(res, 200, {
        tarea: tasks[0],
        alumnos: students.map(student => ({
          ...student,
          estadoAlumno: calcularEstadoEntrega({
            fechaLimite: student.fechaLimite,
            fechaEntregaReal: student.fechaEntregaRealDia,
            fechaActual: student.fechaActual
          })
        }))
      });
    }
    if (taskAction && taskAction[2] === 'entrega' && req.method === 'POST') {
      if (session.role !== 'student') return json(res, 403, {error: 'Solo el alumno asignado puede entregar esta tarea.'});
      const [tasks] = await pool.query(
        `SELECT t.idTarea
         FROM tarea t
         INNER JOIN matricula m
           ON m.idAsignacion = t.idAsignacion AND m.idAlumno = ? AND m.estado = 'activa'
         INNER JOIN asignacion_docente ad
           ON ad.idAsignacion = m.idAsignacion AND ad.estado = 'activa'
         WHERE t.idTarea = ?`,
        [session.idAlumno, Number(taskAction[1])]
      );
      if (!tasks.length) return json(res, 404, {error: 'No se encontró la tarea en tus asignaciones activas.'});
      await pool.query(
        `INSERT INTO entrega_tarea (idTarea, idAlumno, fechaEntregaReal)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE fechaEntregaReal = COALESCE(fechaEntregaReal, CURRENT_TIMESTAMP)`,
        [Number(taskAction[1]), session.idAlumno]
      );
      return json(res, 200, {mensaje: 'La tarea quedó marcada como entregada.'});
    }
    if (url.pathname === '/api/alumno' && req.method === 'POST') {
      if (!['jefe', 'registrador'].includes(session.role)) {
        return json(res, 403, {error: 'Tu rol no tiene permiso para registrar alumnos.'});
      }
      try {
        const temporaryPassword = randomBytes(12).toString('hex');
        const result = await registrarAlumno(pool, await body(req), {
          passwordHash: await hashPassword(temporaryPassword)
        });
        if (result.status) {
          return json(res, result.status, {error: result.error});
        }
        return json(res, 201, {
          id: result.id,
          correo: result.correo,
          contrasenaTemporal: temporaryPassword,
          mensaje: 'Alumno registrado. Debe cambiar la contraseña al iniciar sesión.'
        });
      } catch (error) {
        if (mysqlUnavailable(error)) {
          return json(res, 503, {error: 'Base de datos no disponible.'});
        }
        throw error;
      }
    }
    if (url.pathname === '/api/personal' && req.method === 'POST') {
      const data = await body(req);
      const role = String(data.rol || '');
      const name = String(data.nombre || '').trim();
      const surname = String(data.apellido || '').trim();
      const dni = String(data.dni || '').trim();
      const phone = String(data.telefono || '').trim();
      const teacherLevel = String(data.nivel || '').trim();
      if (!['teacher', 'registrador'].includes(role)) return json(res, 400, {error: 'El rol de personal no es válido.'});
      if (session.role !== 'jefe' &&
          !(session.role === 'registrador' && role === 'teacher')) {
        return json(res, 403, {error: 'Tu rol no tiene permiso para registrar este tipo de personal.'});
      }
      if (!name || !surname) {
        return json(res, 400, {error: 'Nombres y apellidos son obligatorios.'});
      }
      if (role === 'teacher' && !['primaria', 'secundaria'].includes(teacherLevel)) {
        return json(res, 400, {error: 'Selecciona Primaria o Secundaria para el docente.'});
      }
      if (!/^\d{8}$/.test(dni) || (phone && !/^\d{9}$/.test(phone))) {
        return json(res, 400, {error: 'Ingresa un DNI de 8 dígitos y, si corresponde, un teléfono de 9 dígitos.'});
      }
      const email = generarCorreoPersonal(name, surname);
      if (!email) return json(res, 400, {error: 'No se pudo generar un correo válido con el nombre y apellido proporcionados.'});
      const temporaryPassword = randomBytes(12).toString('hex');
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [existingEmails] = await connection.query(
          `SELECT correo FROM usuario WHERE LOWER(correo) = ?
           UNION ALL
           SELECT correo FROM docente WHERE LOWER(correo) = ?
           UNION ALL
           SELECT correo FROM alumno WHERE LOWER(correo) = ?
           LIMIT 1`,
          [email, email, email]
        );
        if (existingEmails.length) {
          await connection.rollback();
          return json(res, 409, {error: `El correo generado ${email} ya está registrado.`});
        }
        const [existingDnis] = await connection.query(
          `SELECT dni FROM alumno WHERE dni = ?
           UNION ALL
           SELECT dni FROM usuario WHERE dni = ?
           UNION ALL
           SELECT dni FROM docente WHERE dni = ?
           LIMIT 1`,
          [dni, dni, dni]
        );
        if (existingDnis.length) {
          await connection.rollback();
          return json(res, 409, {error: 'El DNI ya está registrado.'});
        }
        let idDocente = null;
        if (role === 'teacher') {
          if (!Array.isArray(data.asignaciones) || !data.asignaciones.length) {
            await connection.rollback();
            return json(res, 400, {error: 'Selecciona el curso y al menos un periodo para el docente.'});
          }
          const seenAssignments = new Set();
          let teacherCourseId = null;
          for (const assignment of data.asignaciones) {
            const period = String(assignment.periodoAcademico || '');
            const courseId = Number(assignment.nrcCurso);
            if (!Number.isInteger(courseId) || courseId <= 0 ||
                !/^\d{4}-(I|II)$/.test(period)) {
              await connection.rollback();
              return json(res, 400, {error: 'Una de las asignaciones de curso y periodo no es válida.'});
            }
            if (teacherCourseId !== null && teacherCourseId !== courseId) {
              await connection.rollback();
              return json(res, 400, {error: 'Cada docente solo puede dictar un curso.'});
            }
            teacherCourseId = courseId;
            const assignmentKey = `${courseId}:${period}`;
            if (seenAssignments.has(assignmentKey)) {
              await connection.rollback();
              return json(res, 400, {error: 'No repitas el mismo curso y periodo para el docente.'});
            }
            seenAssignments.add(assignmentKey);
            const [existingReferences] = await connection.query(
              `SELECT c.nrcCurso, aa.periodoAcademico
               FROM curso c CROSS JOIN anio_academico aa
               WHERE c.nrcCurso = ? AND aa.periodoAcademico = ? LIMIT 1`,
              [courseId, period]
            );
            if (!existingReferences.length) {
              await connection.rollback();
              return json(res, 400, {error: 'Registra el curso y el periodo académico antes de asignar al docente.'});
            }
          }
          const [teacher] = await connection.query(
            'INSERT INTO docente (nombre, apellido, dni, nivel, correo, telefono, nrcCurso, estado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [name, surname, dni, teacherLevel, email, phone || null, teacherCourseId, 'activo']
          );
          idDocente = teacher.insertId;
        }
        const [account] = await connection.query(
          `INSERT INTO usuario
             (correo, contrasena, nombre, rol, idDocente, dni, telefono, estado, debeCambiarContrasena)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'activo', 1)`,
          [email, await hashPassword(temporaryPassword), `${name} ${surname}`, role, idDocente,
            dni, phone || null]
        );
        if (role === 'teacher') {
          for (const assignment of data.asignaciones) {
            const [result] = await connection.query(
              `INSERT INTO asignacion_docente
                 (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico)
               SELECT ?, ?, grupos.nivel, grupos.grado, grupos.seccion, ?
               FROM (
                 SELECT nivel, grado, seccion FROM alumno GROUP BY nivel, grado, seccion
               ) grupos
               WHERE grupos.nivel = ?`,
              [idDocente, Number(assignment.nrcCurso), assignment.periodoAcademico, teacherLevel]
            );
            if (!result.affectedRows) throw new Error('No existen secciones disponibles para asignar al docente.');
          }
        }
        await connection.commit();
        return json(res, 201, {
          id: account.insertId,
          correo: email,
          contrasenaTemporal: temporaryPassword,
          mensaje: 'Personal registrado. Debe cambiar la contraseña al iniciar sesión.'
        });
      } catch (error) {
        await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY' &&
            String(error.message).includes('uq_asignacion_docente_oferta')) {
          return json(res, 409, {error: 'El docente ya está asignado a ese curso, grado, sección y periodo.'});
        }
        if (error.code === 'ER_DUP_ENTRY' &&
            /uq_(docente|usuario)_dni/.test(String(error.message))) {
          return json(res, 409, {error: 'El DNI ya está registrado.'});
        }
        if (error.code === 'ER_DUP_ENTRY') return json(res, 409, {error: 'El correo ya está registrado.'});
        throw error;
      } finally {
        connection.release();
      }
    }
    if (url.pathname === '/api/curso' && req.method === 'GET') {
      if (!['jefe', 'teacher', 'registrador'].includes(session.role)) return json(res, 403, {error: 'Tu rol no puede consultar cursos.'});
      const requestedLevel = url.searchParams.get('nivel');
      const requestedGrade = url.searchParams.get('grado');
      const requestedSection = url.searchParams.get('seccion');
      const requestedPeriod = url.searchParams.get('periodo');
      if (requestedLevel !== null || requestedGrade !== null ||
          requestedSection !== null || requestedPeriod !== null) {
        if (session.role !== 'jefe') {
          return json(res, 403, {error: 'Solo el jefe puede consultar cursos disponibles para matrícula.'});
        }
        const numericGrade = Number(requestedGrade);
        const maxGrade = requestedLevel === 'primaria' ? 6 : requestedLevel === 'secundaria' ? 5 : 0;
        if (!maxGrade || !Number.isInteger(numericGrade) ||
            numericGrade < 1 || numericGrade > maxGrade ||
            !['A', 'B', 'C'].includes(requestedSection || '') ||
            !/^\d{4}-(I|II)$/.test(requestedPeriod || '')) {
          return json(res, 400, {error: 'Selecciona nivel, grado, sección y periodo académicos válidos.'});
        }
        const [rows] = await pool.query(
          `SELECT ad.idAsignacion, c.nrcCurso, c.nombreCurso, d.idDocente,
                  CONCAT(d.nombre, ' ', d.apellido) AS nombreDocente
           FROM asignacion_docente ad
           INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso AND c.estado = 'activo'
           INNER JOIN docente d ON d.idDocente = ad.idDocente AND d.estado = 'activo'
           WHERE ad.nivel = ? AND d.nivel = ad.nivel
             AND ad.grado = ? AND ad.seccion = ?
             AND ad.periodoAcademico = ? AND ad.estado = 'activa'
           ORDER BY c.nombreCurso, d.apellido, d.nombre`,
          [requestedLevel, numericGrade, requestedSection, requestedPeriod]
        );
        return json(res, 200, rows);
      }
      const [rows] = session.role === 'teacher'
        ? await pool.query(
          `SELECT c.* FROM docente d
           INNER JOIN curso c ON c.nrcCurso = d.nrcCurso
           WHERE d.idDocente = ?`,
          [session.idDocente]
        )
        : await pool.query('SELECT * FROM curso ORDER BY nombreCurso');
      return json(res, 200, rows);
    }
    if (url.pathname === '/api/docente' && req.method === 'GET') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede consultar docentes.'});
      const [rows] = await pool.query(
        `SELECT d.idDocente, d.nombre, d.apellido, d.nivel, d.correo, d.nrcCurso,
                d.estado, c.nombreCurso
         FROM docente d
         INNER JOIN curso c ON c.nrcCurso = d.nrcCurso
         ORDER BY d.apellido, d.nombre`
      );
      return json(res, 200, rows);
    }
    if (url.pathname === '/api/curso' && req.method === 'POST') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede gestionar cursos.'});
      const data = await body(req);
      const nrcCurso = Number(data.nrcCurso);
      const nombreCurso = String(data.nombreCurso || '').trim();
      if (!Number.isInteger(nrcCurso) || nrcCurso <= 0 || !nombreCurso || nombreCurso.length > 150) {
        return json(res, 400, {error: 'El código y nombre del curso son obligatorios y deben ser válidos.'});
      }
      const [duplicates] = await pool.query(
        'SELECT nrcCurso FROM curso WHERE nrcCurso = ? OR LOWER(nombreCurso) = LOWER(?) LIMIT 1',
        [nrcCurso, nombreCurso]
      );
      if (duplicates.length) return json(res, 409, {error: 'Ya existe un curso con ese código o nombre.'});
      const [result] = await pool.query(
        `INSERT INTO curso (nrcCurso, nombreCurso, descripcion, creditos, horasSemanal, estado)
         VALUES (?, ?, ?, ?, ?, 'activo')`,
        [nrcCurso, nombreCurso, data.descripcion || null, data.creditos || null, data.horasSemanal || null]
      );
      return json(res, 201, {id: result.insertId || nrcCurso, mensaje: 'Curso registrado.'});
    }
    const courseMatch = /^\/api\/curso\/(\d+)$/.exec(url.pathname);
    if (courseMatch && req.method === 'PUT') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede gestionar cursos.'});
      const data = await body(req);
      const allowed = {nombreCurso: 'nombreCurso', descripcion: 'descripcion', creditos: 'creditos', horasSemanal: 'horasSemanal', estado: 'estado'};
      const columns = Object.keys(allowed).filter(key => Object.prototype.hasOwnProperty.call(data, key));
      if (!columns.length) return json(res, 400, {error: 'No hay campos válidos para actualizar.'});
      if (data.nombreCurso !== undefined && !String(data.nombreCurso).trim()) {
        return json(res, 400, {error: 'El nombre del curso es obligatorio.'});
      }
      const values = columns.map(key => key === 'nombreCurso' ? String(data[key]).trim() : data[key]);
      const [result] = await pool.query(
        `UPDATE curso SET ${columns.map(key => `\`${allowed[key]}\` = ?`).join(', ')} WHERE nrcCurso = ?`,
        [...values, Number(courseMatch[1])]
      );
      if (!result.affectedRows) return json(res, 404, {error: 'Curso no encontrado.'});
      return json(res, 200, {mensaje: 'Curso actualizado.'});
    }
    if (url.pathname === '/api/anio-academico' && req.method === 'GET') {
      if (!['jefe', 'teacher', 'registrador'].includes(session.role)) return json(res, 403, {error: 'Tu rol no puede consultar años académicos.'});
      const [rows] = await pool.query('SELECT * FROM anio_academico ORDER BY periodoAcademico DESC');
      return json(res, 200, rows);
    }
    if (url.pathname === '/api/anio-academico' && req.method === 'POST') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede gestionar años académicos.'});
      const data = await body(req);
      const periodo = String(data.periodoAcademico || '').trim();
      const fechaInicio = String(data.fechaInicio || '').trim();
      const fechaFin = String(data.fechaFin || '').trim();
      if (!/^\d{4}-(I|II)$/.test(periodo)) return json(res, 400, {error: 'El periodo debe tener formato AAAA-I o AAAA-II.'});
      if (!isValidIsoDate(fechaInicio) ||
          (fechaFin && (!isValidIsoDate(fechaFin) || fechaFin < fechaInicio))) {
        return json(res, 400, {error: 'Ingresa una fecha de inicio válida y una fecha de fin posterior o igual (opcional).'});
      }
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query(
          'INSERT INTO anio_academico (periodoAcademico, estado, fechaInicio, fechaFin) VALUES (?, ?, ?, ?)',
          [periodo, 'activo', fechaInicio, fechaFin || null]
        );
        const [result] = await connection.query(
          `INSERT INTO asignacion_docente
             (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico)
           SELECT d.idDocente, d.nrcCurso, grupos.nivel, grupos.grado, grupos.seccion, ?
           FROM docente d
           CROSS JOIN (
             SELECT nivel, grado, seccion FROM alumno GROUP BY nivel, grado, seccion
           ) grupos
           WHERE d.estado = 'activo' AND d.nivel = grupos.nivel`,
          [periodo]
        );
        await connection.commit();
        return json(res, 201, {
          periodoAcademico: periodo,
          cantidadAsignaciones: result.affectedRows,
          mensaje: 'Periodo creado y ofertas generadas en el nivel de cada docente.'
        });
      } catch (error) {
        await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY') return json(res, 409, {error: 'Ese periodo académico ya existe.'});
        throw error;
      } finally {
        connection.release();
      }
    }
    const academicPeriodMatch = /^\/api\/anio-academico\/(\d{4}-(?:I|II))$/.exec(url.pathname);
    if (academicPeriodMatch && req.method === 'PUT') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede gestionar años académicos.'});
      const data = await body(req);
      const fechaInicio = String(data.fechaInicio || '').trim();
      const fechaFin = String(data.fechaFin || '').trim();
      if (!isValidIsoDate(fechaInicio) ||
          (fechaFin && (!isValidIsoDate(fechaFin) || fechaFin < fechaInicio))) {
        return json(res, 400, {error: 'Ingresa una fecha de inicio válida y una fecha de fin posterior o igual (opcional).'});
      }
      const [periods] = await pool.query(
        'SELECT periodoAcademico FROM anio_academico WHERE periodoAcademico = ?',
        [academicPeriodMatch[1]]
      );
      if (!periods.length) return json(res, 404, {error: 'No se encontró el periodo académico.'});
      await pool.query(
        'UPDATE anio_academico SET fechaInicio = ?, fechaFin = ? WHERE periodoAcademico = ?',
        [fechaInicio, fechaFin || null, academicPeriodMatch[1]]
      );
      return json(res, 200, {mensaje: 'Fechas del periodo actualizadas.'});
    }
    if (url.pathname === '/api/asignacion-docente' && req.method === 'GET') {
      if (!['jefe', 'teacher'].includes(session.role)) return json(res, 403, {error: 'Tu rol no puede consultar asignaciones.'});
      return json(res, 200, await listarAsignaciones(pool, session));
    }
    if (url.pathname === '/api/asignacion-docente' && req.method === 'POST') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede gestionar asignaciones.'});
      const data = await body(req);
      const idDocente = Number(data.idDocente);
      const nrcCurso = Number(data.nrcCurso);
      const periodo = String(data.periodoAcademico || '').trim();
      if (!Number.isInteger(idDocente) || !Number.isInteger(nrcCurso) ||
          idDocente <= 0 || nrcCurso <= 0 || !/^\d{4}-(I|II)$/.test(periodo)) {
        return json(res, 400, {error: 'Selecciona un docente, curso y periodo académico válidos.'});
      }
      const [teachers] = await pool.query(
        'SELECT nrcCurso, nivel FROM docente WHERE idDocente = ?',
        [idDocente]
      );
      if (!teachers.length) return json(res, 404, {error: 'El docente seleccionado no existe.'});
      if (Number(teachers[0].nrcCurso) !== nrcCurso) {
        return json(res, 400, {error: 'El docente solo puede dictar el curso que tiene asignado.'});
      }
      try {
        const [result] = await pool.query(
          `INSERT IGNORE INTO asignacion_docente
             (idDocente, nrcCurso, nivel, grado, seccion, periodoAcademico)
           SELECT ?, ?, grupos.nivel, grupos.grado, grupos.seccion, ?
           FROM (
             SELECT nivel, grado, seccion FROM alumno GROUP BY nivel, grado, seccion
           ) grupos
           WHERE grupos.nivel = ?`,
          [idDocente, nrcCurso, periodo, teachers[0].nivel]
        );
        return json(res, 200, {
          cantidad: result.affectedRows,
          mensaje: result.affectedRows
            ? 'Docente asignado a todas las secciones de su nivel.'
            : 'El docente ya estaba asignado a todas las secciones de su nivel.'
        });
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          return json(res, 409, {error: 'Este docente ya está asignado a ese curso, grado, sección y periodo.'});
        }
        if (error.code === 'ER_NO_REFERENCED_ROW_2') return json(res, 400, {error: 'El docente, curso o periodo no existe.'});
        throw error;
      }
    }
    if (url.pathname === '/api/asistencia/alumnos' && req.method === 'GET') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo los docentes pueden consultar listas de asistencia.'});
      const idAsignacion = Number(url.searchParams.get('idAsignacion'));
      const fecha = String(url.searchParams.get('fecha') || new Date().toISOString().slice(0, 10));
      if (!Number.isInteger(idAsignacion) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        return json(res, 400, {error: 'La asignación y fecha deben ser válidas.'});
      }
      return json(res, 200, await obtenerListaAsignacion(pool, session, idAsignacion, fecha));
    }
    if (url.pathname === '/api/asistencia' && req.method === 'GET') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo los docentes pueden consultar este historial.'});
      const idAsignacion = Number(url.searchParams.get('idAsignacion'));
      if (!Number.isInteger(idAsignacion)) return json(res, 400, {error: 'La asignación es obligatoria.'});
      return json(res, 200, await obtenerHistorialAsistencia(pool, session, idAsignacion));
    }
    if (url.pathname === '/api/asistencia' && req.method === 'POST') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo los docentes pueden registrar asistencia.'});
      const result = await guardarAsistencias(pool, session, await body(req));
      return json(res, result.status || 200, result.status ? {error: result.error} : result);
    }
    if (url.pathname === '/api/calificacion' && req.method === 'GET') {
      if (session.role === 'student') {
        const [rows] = await pool.query(
          `SELECT cal.*, c.nombreCurso, d.nombre AS nombreDocente, d.apellido AS apellidoDocente
           FROM calificacion cal
           INNER JOIN curso c ON c.nrcCurso = cal.nrcCurso
           LEFT JOIN docente d ON d.idDocente = cal.idDocente
           WHERE cal.idAlumno = ?
           ORDER BY cal.periodoAcademico DESC, c.nombreCurso, cal.fecha`,
          [session.idAlumno]
        );
        return json(res, 200, rows);
      }
      if (session.role !== 'teacher') return json(res, 403, {error: 'Tu rol no puede consultar calificaciones.'});
      const idAsignacion = Number(url.searchParams.get('idAsignacion'));
      if (!Number.isInteger(idAsignacion)) return json(res, 400, {error: 'La asignación es obligatoria.'});
      return json(res, 200, await obtenerCalificacionesAsignacion(pool, session, idAsignacion));
    }
    if (url.pathname === '/api/calificacion' && req.method === 'POST') {
      if (session.role !== 'teacher') return json(res, 403, {error: 'Solo los docentes pueden registrar calificaciones.'});
      const result = await guardarCalificaciones(pool, session, await body(req));
      return json(res, result.status || 200, result.status ? {error: result.error} : result);
    }
    if (url.pathname === '/api/matricula' && req.method === 'GET') {
      if (session.role !== 'jefe') {
        return json(res, 403, {error: 'Tu rol no tiene permiso para esta consulta.'});
      }
      const requestedLimit = url.searchParams.get('limite');
      const limit = requestedLimit === null ? 500 : Number(requestedLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
        return json(res, 400, {error: 'El límite debe ser un número entero entre 1 y 1000.'});
      }
      const [enrollments] = await pool.query(
        `SELECT m.*, CONCAT(a.nombre, ' ', a.apellido) AS nombreAlumno,
                c.nombreCurso, CONCAT(d.nombre, ' ', d.apellido) AS nombreDocente
         FROM matricula m
         INNER JOIN alumno a ON a.idAlumno = m.idAlumno
         INNER JOIN curso c ON c.nrcCurso = m.nrcCurso
         INNER JOIN asignacion_docente ad ON ad.idAsignacion = m.idAsignacion
         INNER JOIN docente d ON d.idDocente = ad.idDocente
         ORDER BY m.idMatricula DESC
         LIMIT ?`,
        [limit]
      );
      return json(res, 200, enrollments);
    }
    if (url.pathname === '/api/matricula/opciones' && req.method === 'GET') {
      if (session.role !== 'student') return json(res, 403, {error: 'Solo los alumnos pueden consultar sus opciones de matrícula.'});
      const [students] = await pool.query(
        'SELECT idAlumno, nivel, grado, seccion FROM alumno WHERE idAlumno = ?',
        [session.idAlumno]
      );
      if (!students.length) return json(res, 404, {error: 'No se encontró el perfil académico del alumno.'});
      const student = students[0];
      const [periods] = await pool.query(
        `SELECT periodoAcademico FROM anio_academico
         WHERE estado = 'activo' AND fechaInicio IS NOT NULL
         ORDER BY periodoAcademico DESC`
      );
      const requestedPeriod = url.searchParams.get('periodo');
      const period = requestedPeriod || (periods[0] && periods[0].periodoAcademico) || '';
      if (requestedPeriod && !periods.some(item => item.periodoAcademico === requestedPeriod)) {
        return json(res, 400, {error: 'El periodo solicitado no está activo para matrícula.'});
      }
      if (!period) {
        return json(res, 200, {
          periodos: [],
          periodoAcademico: '',
          ubicacion: student,
          cursos: [],
          matriculas: []
        });
      }
      const [courses] = await pool.query(
        `SELECT ad.idAsignacion, ad.nrcCurso, c.nombreCurso, ad.idDocente,
                CONCAT(d.nombre, ' ', d.apellido) AS nombreDocente
         FROM asignacion_docente ad
         INNER JOIN curso c ON c.nrcCurso = ad.nrcCurso AND c.estado = 'activo'
         INNER JOIN docente d ON d.idDocente = ad.idDocente AND d.estado = 'activo'
         WHERE ad.nivel = ? AND d.nivel = ad.nivel
           AND ad.grado = ? AND ad.seccion = ?
           AND ad.periodoAcademico = ? AND ad.estado = 'activa'
           AND NOT EXISTS (
             SELECT 1 FROM matricula m
             WHERE m.idAlumno = ? AND m.nrcCurso = ad.nrcCurso
               AND m.periodoAcademico = ad.periodoAcademico
               AND m.estado = 'activa'
           )
         ORDER BY c.nombreCurso, d.apellido, d.nombre`,
        [student.nivel, student.grado, student.seccion, period, session.idAlumno]
      );
      const [enrollments] = await pool.query(
        `SELECT m.nrcCurso, c.nombreCurso, CONCAT(d.nombre, ' ', d.apellido) AS nombreDocente
         FROM matricula m
         INNER JOIN asignacion_docente ad ON ad.idAsignacion = m.idAsignacion
         INNER JOIN curso c ON c.nrcCurso = m.nrcCurso
         INNER JOIN docente d ON d.idDocente = ad.idDocente
         WHERE m.idAlumno = ? AND m.periodoAcademico = ? AND m.estado = 'activa'
         ORDER BY c.nombreCurso`,
        [session.idAlumno, period]
      );
      return json(res, 200, {
        periodos: periods.map(item => item.periodoAcademico),
        periodoAcademico: period,
        ubicacion: student,
        cursos: courses,
        matriculas: enrollments
      });
    }
    if (url.pathname === '/api/matricula' && req.method === 'POST') {
      if (!['jefe', 'student'].includes(session.role)) {
        return json(res, 403, {error: 'Tu rol no puede registrar matrículas.'});
      }
      const requestData = await body(req);
      const options = session.role === 'student'
        ? {selfEnrollment: true, studentId: session.idAlumno}
        : {};
      const result = await registrarMatricula(pool, requestData, options);
      return json(res, result.status || 201, result.status ? {error: result.error} : result);
    }
    const enrollmentMatch = /^\/api\/matricula\/(\d+)$/.exec(url.pathname);
    if (enrollmentMatch && req.method === 'PUT') {
      if (session.role !== 'jefe') return json(res, 403, {error: 'Solo el jefe académico puede actualizar matrículas.'});
      const data = await body(req);
      const status = String(data.estado || '');
      if (!['activa', 'retirada'].includes(status)) {
        return json(res, 400, {error: 'El estado debe ser activa o retirada.'});
      }
      const [rows] = await pool.query(
        `SELECT idMatricula, idAlumno, nrcCurso, idAsignacion, periodoAcademico,
                nivel, grado, seccion, modalidad, estado
         FROM matricula WHERE idMatricula = ?`,
        [Number(enrollmentMatch[1])]
      );
      const enrollment = rows[0];
      if (!enrollment) return json(res, 404, {error: 'No se encontró la matrícula.'});
      if (status === 'activa' && enrollment.estado !== 'activa') {
        const result = await registrarMatricula(pool, {
          idAlumno: enrollment.idAlumno,
          nivel: enrollment.nivel,
          grado: enrollment.grado,
          seccion: enrollment.seccion,
          periodoAcademico: enrollment.periodoAcademico,
          modalidad: enrollment.modalidad,
          cursos: [{nrcCurso: enrollment.nrcCurso, idAsignacion: enrollment.idAsignacion}]
        });
        if (result.status) return json(res, result.status, {error: result.error});
        return json(res, 200, {mensaje: 'Matrícula reactivada tras validar la oferta.', ...result});
      }
      if (status === 'retirada' && enrollment.estado !== 'retirada') {
        await pool.query(
          "UPDATE matricula SET estado = 'retirada' WHERE idMatricula = ? AND estado = 'activa'",
          [Number(enrollmentMatch[1])]
        );
      }
      return json(res, 200, {mensaje: 'Estado de matrícula actualizado.', estado: status});
    }
    return json(res, 404, {error: 'Ruta no encontrada'});
  } catch (error) {
    if (mysqlUnavailable(error)) {
      return json(res, 503, {error: 'Base de datos no disponible.'});
    }
    console.error(error.message);
    return json(res, 500, {error: 'Error de base de datos', detalle: error.message});
  }
}

const server = http.createServer(request);
server.listen(PORT, () => {
  console.log(`API academica disponible en http://localhost:${PORT}`);
  hashLegacyPasswords().catch(error => {
    console.error('No se pudieron convertir las contraseñas heredadas a hash:', error.message);
  });
});
