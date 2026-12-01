const test = require('node:test');
const assert = require('node:assert/strict');
const {registrarAlumno} = require('./alumnos');

function fechaNacimientoDeSeisAnios() {
  const today = new Date();
  const day = today.getMonth() === 1 && today.getDate() === 29 ? 28 : today.getDate();
  return [
    today.getFullYear() - 6,
    String(today.getMonth() + 1).padStart(2, '0'),
    String(day).padStart(2, '0')
  ].join('-');
}

test('genera ofertas docentes del grupo del alumno en todos los periodos activos', async () => {
  const statements=[];
  let committed=false;
  const connection={
    async beginTransaction(){},
    async commit(){committed=true;},
    async rollback(){},
    release(){},
    async query(sql, values){
      statements.push({sql,values});
      if(sql.startsWith('SELECT idAlumno'))return [[],[]];
      if(sql.startsWith('INSERT INTO alumno'))return [{insertId:42},[]];
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarAlumno(
    {getConnection:async()=>connection},
    {
      nombre:'Alumno',
      apellido:'Prueba',
      dni:'12345678',
      fechaNacimiento:fechaNacimientoDeSeisAnios(),
      nivel:'primaria',
      grado:1,
      seccion:'A',
      apoderadoNombre:'Apoderado Prueba',
      apoderadoTelefono:'999999999'
    },
    {passwordHash:'scrypt$test'}
  );
  const offerInsert=statements.find(item=>item.sql.startsWith('INSERT IGNORE INTO asignacion_docente'));
  const accountInsert=statements.find(item=>item.sql.startsWith('INSERT INTO usuario'));
  assert.equal(committed,true);
  assert.equal(result.id,42);
  assert.ok(accountInsert);
  assert.deepEqual(accountInsert.values.slice(1),['scrypt$test','Alumno Prueba',42,'12345678']);
  assert.deepEqual(statements[0].values,['12345678','12345678','12345678']);
  assert.deepEqual(offerInsert.values,['primaria',1,'A','primaria']);
  assert.match(offerInsert.sql,/aa\.estado = 'activo'/);
  assert.match(offerInsert.sql,/d\.nivel = \?/);
});
