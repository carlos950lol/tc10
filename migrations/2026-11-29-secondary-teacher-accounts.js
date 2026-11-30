const mysql = require('mysql2/promise');
const {randomBytes, scryptSync} = require('node:crypto');
const {generarCorreoPersonal} = require('../backend/validaciones/personal');

const profiles = [
  {idDocente: 19, nombre: 'Valeria Camila', apellido: 'Rios Paredes', telefono: '984100001'},
  {idDocente: 20, nombre: 'Mateo Alejandro', apellido: 'Salazar Huaman', telefono: '984100002'},
  {idDocente: 21, nombre: 'Camila Lucia', apellido: 'Cardenas Medina', telefono: '984100003'},
  {idDocente: 22, nombre: 'Diego Alonso', apellido: 'Quiroz Rojas', telefono: '984100004'},
  {idDocente: 23, nombre: 'Emilia Fernanda', apellido: 'Valdivia Cruz', telefono: '984100005'},
  {idDocente: 24, nombre: 'Fabio Andres', apellido: 'Lujan Herrera', telefono: '984100006'},
  {idDocente: 25, nombre: 'Gabriela Noemi', apellido: 'Villanueva Soto', telefono: '984100007'},
  {idDocente: 26, nombre: 'Hugo Martin', apellido: 'Cabrera Leon', telefono: '984100008'},
  {idDocente: 27, nombre: 'Ines Patricia', apellido: 'Contreras Flores', telefono: '984100009'},
  {idDocente: 28, nombre: 'Joaquin Rafael', apellido: 'Montes Silva', telefono: '984100010'},
  {idDocente: 29, nombre: 'Karen Marisol', apellido: 'Tello Vargas', telefono: '984100011'},
  {idDocente: 30, nombre: 'Luis Enrique', apellido: 'Arce Campos', telefono: '984100012'},
  {idDocente: 31, nombre: 'Mariana Belen', apellido: 'Fuentes Ibarra', telefono: '984100013'},
  {idDocente: 32, nombre: 'Nicolas Eduardo', apellido: 'Delgado Ruiz', telefono: '984100014'},
  {idDocente: 33, nombre: 'Olivia Teresa', apellido: 'Mendez Garcia', telefono: '984100015'},
  {idDocente: 34, nombre: 'Pedro Ivan', apellido: 'Ponce Gutierrez', telefono: '984100016'},
  {idDocente: 35, nombre: 'Renata Sofia', apellido: 'Benavides Torres', telefono: '984100017'},
  {idDocente: 36, nombre: 'Sergio Daniel', apellido: 'Espinoza Cueva', telefono: '984100018'}
];

function databaseConfig() {
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'sistema_academico'
  };
}

function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function assertEmailAvailable(connection, email, teacherId) {
  const [rows] = await connection.query(
    `SELECT correo FROM docente WHERE LOWER(correo) = ? AND idDocente <> ?
     UNION ALL SELECT correo FROM usuario WHERE LOWER(correo) = ?
     UNION ALL SELECT correo FROM alumno WHERE LOWER(correo) = ?
     LIMIT 1`,
    [email, teacherId, email, email]
  );
  if (rows.length) throw new Error(`El correo ficticio ${email} ya está ocupado.`);
}

async function assertPhoneAvailable(connection, phone, teacherId) {
  const [[row]] = await connection.query(
    'SELECT COUNT(*) AS cantidad FROM docente WHERE telefono = ? AND idDocente <> ?',
    [phone, teacherId]
  );
  if (Number(row.cantidad)) {
    throw new Error(`El teléfono ficticio del docente ${teacherId} ya está ocupado.`);
  }
}

async function runMigration() {
  const config = databaseConfig();
  const password = process.env.PERSONAL_DEFAULT_PASSWORD;
  if (config.database !== 'sistema_academico') {
    throw new Error('Esta migración solo puede ejecutarse contra sistema_academico.');
  }
  if (!password || password.length < 10) {
    throw new Error('Configura PERSONAL_DEFAULT_PASSWORD con al menos 10 caracteres en .env.');
  }

  const connection = await mysql.createConnection(config);
  let transactionOpen = false;
  try {
    const [teachers] = await connection.query(
      `SELECT idDocente, nivel, nombre, apellido, correo
       FROM docente WHERE idDocente BETWEEN 19 AND 36 ORDER BY idDocente`
    );
    if (teachers.length !== profiles.length ||
        teachers.some((teacher, index) =>
          Number(teacher.idDocente) !== profiles[index].idDocente ||
          teacher.nivel !== 'secundaria')) {
      throw new Error('Se esperaban los 18 perfiles secundarios con IDs del 19 al 36.');
    }

    const [accounts] = await connection.query(
      'SELECT idUsuario, idDocente FROM usuario WHERE idDocente BETWEEN 19 AND 36'
    );
    if (accounts.length) {
      throw new Error('Ya existen cuentas para esos docentes; no se modificó ningún registro.');
    }

    const [[phoneColumn]] = await connection.query(
      `SELECT COUNT(*) AS cantidad FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'docente' AND COLUMN_NAME = 'telefono'`
    );
    if (!Number(phoneColumn.cantidad)) {
      throw new Error('La tabla docente no contiene el campo telefono.');
    }

    const preparedProfiles = profiles.map(profile => {
      const email = generarCorreoPersonal(profile.nombre, profile.apellido);
      if (!email) throw new Error(`No se pudo generar un correo para el docente ${profile.idDocente}.`);
      return {...profile, email};
    });
    if (new Set(preparedProfiles.map(profile => profile.email)).size !== profiles.length) {
      throw new Error('Los correos ficticios generados no son únicos.');
    }
    for (const profile of preparedProfiles) {
      await assertEmailAvailable(connection, profile.email, profile.idDocente);
      await assertPhoneAvailable(connection, profile.telefono, profile.idDocente);
    }

    await connection.beginTransaction();
    transactionOpen = true;
    for (const profile of preparedProfiles) {
      await connection.query(
        `UPDATE docente
         SET nombre = ?, apellido = ?, correo = ?, telefono = ?
         WHERE idDocente = ? AND nivel = 'secundaria'`,
        [profile.nombre, profile.apellido, profile.email, profile.telefono, profile.idDocente]
      );
      await connection.query(
        `INSERT INTO usuario
           (correo, contrasena, nombre, rol, idDocente, estado, debeCambiarContrasena)
         VALUES (?, ?, ?, 'teacher', ?, 'activo', 1)`,
        [
          profile.email,
          hashPassword(password),
          `${profile.nombre} ${profile.apellido}`,
          profile.idDocente
        ]
      );
    }

    const [[accountCounts]] = await connection.query(
      `SELECT COUNT(*) AS total,
         SUM(u.rol = 'teacher' AND u.estado = 'activo'
             AND u.debeCambiarContrasena = 1
             AND u.correo = d.correo) AS validas
       FROM usuario u
       INNER JOIN docente d ON d.idDocente = u.idDocente
       WHERE d.idDocente BETWEEN 19 AND 36 AND d.nivel = 'secundaria'`
    );
    if (Number(accountCounts.total) !== profiles.length ||
        Number(accountCounts.validas) !== profiles.length) {
      throw new Error('No quedaron 18 cuentas docentes activas con cambio de contraseña obligatorio.');
    }

    await connection.commit();
    transactionOpen = false;
    console.log(JSON.stringify({
      message: 'Perfiles y cuentas de Secundaria completados.',
      perfiles: preparedProfiles.map(({idDocente, nombre, apellido, email, telefono}) => ({
        idDocente, nombre, apellido, correo: email, telefono
      })),
      cuentasCreadas: Number(accountCounts.total),
      cambioContrasenaAlIniciar: true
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
