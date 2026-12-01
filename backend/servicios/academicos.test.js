const test = require('node:test');
const assert = require('node:assert/strict');
const {registrarMatricula} = require('./academicos');

const poolShouldNotBeUsed = {
  getConnection() {
    throw new Error('No debe conectarse con datos inválidos.');
  }
};

const ubicacionValida = {nivel: 'primaria', grado: 6, seccion: 'B'};

test('rechaza matrículas con curso repetido antes de abrir una transacción', async () => {
  const result = await registrarMatricula(poolShouldNotBeUsed, {
    idAlumno: 1,
    ...ubicacionValida,
    cursos: [{nrcCurso: 1101, idAsignacion: 301}, {nrcCurso: 1101, idAsignacion: 301}],
    periodoAcademico: '2026-II'
  });
  assert.equal(result.status, 400);
  assert.match(result.error, /no repitas cursos/);
});

test('rechaza matrículas con nivel, grado, sección o periodo no válidos', async () => {
  const result = await registrarMatricula(poolShouldNotBeUsed, {
    idAlumno: 1,
    nivel: 'secundaria',
    grado: 6,
    seccion: 'D',
    cursos: [{nrcCurso: 1101, idAsignacion: 301}],
    periodoAcademico: '2026'
  });
  assert.equal(result.status, 400);
  assert.match(result.error, /válidos/);
});

test('rechaza matrículas si un curso no tiene docente para esa sección y periodo', async () => {
  const statements=[];
  let committed=false;
  const connection={
    async beginTransaction(){},
    async commit(){committed=true;},
    async rollback(){},
    release(){},
    async query(sql, values){
      statements.push({sql,values});
      if(sql.startsWith('SELECT idAlumno'))return [[{idAlumno:7,fechaNacimiento:'2015-04-20'}],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101},{nrcCurso:1102}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[{idAsignacion:301,nrcCurso:1101,idDocente:3}],[]];
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    ...ubicacionValida,
    cursos:[{nrcCurso:1101,idAsignacion:301},{nrcCurso:1102,idAsignacion:402}],
    periodoAcademico:'2026-II'
  });
  assert.equal(committed,false);
  assert.equal(result.status,400);
  assert.match(result.error,/docentes no están asignados/);
  assert.deepEqual(
    statements.find(item=>item.sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente')).values,
    [1101,1102,'primaria',6,'B','2026-II']
  );
  const offeringsQuery=statements.find(item=>item.sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente')).sql;
  assert.match(offeringsQuery,/c\.estado = 'activo'/);
  assert.match(offeringsQuery,/d\.estado = 'activo'/);
  assert.equal(statements.some(item=>item.sql.startsWith('INSERT INTO matricula')),false);
});

test('registra cursos múltiples dentro de una transacción y conserva su sección y periodo', async () => {
  const statements=[];
  let insertedId=10;
  let committed=false;
  const connection={
    async beginTransaction(){},
    async commit(){committed=true;},
    async rollback(){},
    release(){},
    async query(sql, values){
      statements.push({sql,values});
      if(sql.startsWith('SELECT idAlumno'))return [[{idAlumno:7,fechaNacimiento:'2015-04-20'}],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101},{nrcCurso:1102}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[{idAsignacion:301,nrcCurso:1101,idDocente:3},{idAsignacion:402,nrcCurso:1102,idDocente:4}],[]];
      if(sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula'))return [[],[]];
      if(sql.startsWith('INSERT INTO matricula')){
        insertedId+=1;
        return [{insertId:insertedId},[]];
      }
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    ...ubicacionValida,
    cursos:[{nrcCurso:1101,idAsignacion:301},{nrcCurso:1102,idAsignacion:402}],
    periodoAcademico:'2026-II',
    modalidad:'Tarde'
  });
  assert.equal(committed,true);
  assert.equal(result.matriculas.length,2);
  assert.deepEqual(result.matriculas.map(item=>item.nrcCurso),[1101,1102]);
  assert.deepEqual(result.matriculas.map(item=>item.idDocente),[3,4]);
  assert.deepEqual(result.matriculas.map(item=>item.idAsignacion),[301,402]);
  assert.ok(statements.filter(item=>item.sql.startsWith('INSERT INTO matricula'))
    .every(item=>[301,402].includes(item.values[2])&&item.values[3]==='2026-II'&&
      item.values[4]==='primaria'&&item.values[5]===6&&item.values[6]==='B'));
});

test('rechaza una matrícula si la edad no corresponde al nivel y grado', async () => {
  let committed = false;
  const statements = [];
  const connection = {
    async beginTransaction(){},
    async commit(){committed = true;},
    async rollback(){},
    release(){},
    async query(sql) {
      statements.push(sql);
      if (sql.startsWith('SELECT idAlumno')) {
        return [[{idAlumno:7,fechaNacimiento:'2018-04-20'}],[]];
      }
      if (sql.startsWith('SELECT periodoAcademico')) {
        return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      }
      return [{affectedRows:1},[]];
    }
  };
  const result = await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    nivel:'primaria',
    grado:6,
    seccion:'B',
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2026-II'
  });
  assert.equal(committed,false);
  assert.equal(result.status,400);
  assert.match(result.error,/edad del alumno/);
  assert.equal(statements.some(sql=>sql.startsWith('INSERT INTO matricula')),false);
});

test('revierte todas las matrículas si falla una inserción intermedia', async () => {
  let inserted = 0;
  let committed = false;
  let rolledBack = false;
  const connection = {
    async beginTransaction(){},
    async commit(){committed = true;},
    async rollback(){rolledBack = true;},
    release(){},
    async query(sql) {
      if (sql.startsWith('SELECT idAlumno')) {
        return [[{idAlumno:7,fechaNacimiento:'2015-04-20'}],[]];
      }
      if (sql.startsWith('SELECT periodoAcademico')) {
        return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      }
      if (sql.startsWith('SELECT nivel, grado, seccion FROM matricula')) {
        return [[],[]];
      }
      if (sql.startsWith('SELECT nrcCurso FROM curso')) {
        return [[{nrcCurso:1101},{nrcCurso:1102}],[]];
      }
      if (sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente')) {
        return [[{idAsignacion:301,nrcCurso:1101,idDocente:3},{idAsignacion:402,nrcCurso:1102,idDocente:4}],[]];
      }
      if (sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula')) {
        return [[],[]];
      }
      if (sql.startsWith('INSERT INTO matricula')) {
        inserted += 1;
        if (inserted === 2) throw new Error('Fallo simulado durante la inserción.');
        return [{insertId:10},[]];
      }
      return [{affectedRows:1},[]];
    }
  };

  await assert.rejects(
    registrarMatricula({getConnection:async()=>connection},{
      idAlumno:7,
      ...ubicacionValida,
      cursos:[{nrcCurso:1101,idAsignacion:301},{nrcCurso:1102,idAsignacion:402}],
      periodoAcademico:'2026-II'
    }),
    /Fallo simulado durante la inserción/
  );
  assert.equal(inserted,2);
  assert.equal(committed,false);
  assert.equal(rolledBack,true);
});

test('el autoservicio usa la identidad y sección de sesión, no las enviadas por el navegador', async () => {
  const statements=[];
  let insertedValues;
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql, values){
      statements.push({sql,values});
      if(sql.startsWith('SELECT idAlumno')) {
        return [[{
          idAlumno:7,fechaNacimiento:'2015-04-20',
          nivel:'primaria',grado:6,seccion:'B'
        }],[]];
      }
      if(sql.startsWith('SELECT periodoAcademico'))return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente')) {
        return [[{idAsignacion:301,nrcCurso:1101,idDocente:3}],[]];
      }
      if(sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula'))return [[],[]];
      if(sql.startsWith('INSERT INTO matricula')){
        insertedValues=values;
        return [{insertId:11},[]];
      }
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula(
    {getConnection:async()=>connection},
    {
      idAlumno:999,
      nivel:'secundaria',
      grado:5,
      seccion:'C',
      cursos:[{nrcCurso:1101,idAsignacion:301}],
      periodoAcademico:'2026-II'
    },
    {selfEnrollment:true,studentId:7}
  );
  assert.equal(result.matriculas[0].idAlumno,7);
  assert.equal(result.matriculas[0].nivel,'primaria');
  assert.equal(result.matriculas[0].grado,6);
  assert.equal(result.matriculas[0].seccion,'B');
  assert.deepEqual(insertedValues,[7,1101,301,'2026-II','primaria',6,'B','presencial']);
  assert.equal(statements.some(item=>item.sql.startsWith('UPDATE alumno')),false);
  assert.match(
    statements.find(item=>item.sql.startsWith('SELECT periodoAcademico')).sql,
    /estado = 'activo'/
  );
  assert.match(
    statements.find(item=>item.sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente')).sql,
    /d\.nivel = asignacion_docente\.nivel/
  );
});

test('el autoservicio rechaza ofertas que no corresponden a la sección del alumno', async () => {
  let inserted=false;
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql){
      if(sql.startsWith('SELECT idAlumno')) {
        return [[{
          idAlumno:7,fechaNacimiento:'2015-04-20',
          nivel:'primaria',grado:6,seccion:'B'
        }],[]];
      }
      if(sql.startsWith('SELECT periodoAcademico'))return [[{periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'}],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[],[]];
      if(sql.startsWith('INSERT INTO matricula'))inserted=true;
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula(
    {getConnection:async()=>connection},
    {
      cursos:[{nrcCurso:1101,idAsignacion:999}],
      periodoAcademico:'2026-II'
    },
    {selfEnrollment:true,studentId:7}
  );
  assert.equal(result.status,400);
  assert.match(result.error,/no están asignados/);
  assert.equal(inserted,false);
});

test('rechaza cursos de otra sección si el alumno ya tiene matrículas activas en el periodo', async () => {
  let inserted=false;
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql){
      if(sql.startsWith('SELECT idAlumno'))return [[{
        idAlumno:7,fechaNacimiento:'2015-04-20',nivel:'primaria',grado:6,seccion:'A'
      }],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{
        periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'
      }],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[{
        nivel:'primaria',grado:6,seccion:'A'
      }],[]];
      if(sql.startsWith('INSERT INTO matricula'))inserted=true;
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    nivel:'primaria',
    grado:6,
    seccion:'B',
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2026-II'
  });
  assert.equal(result.status,409);
  assert.match(result.error,/otra sección/);
  assert.equal(inserted,false);
});

test('reactiva una matrícula retirada y reemplaza la oferta docente sin duplicar la fila', async () => {
  const statements=[];
  let inserted=false;
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql,values){
      statements.push({sql,values});
      if(sql.startsWith('SELECT idAlumno'))return [[{
        idAlumno:7,fechaNacimiento:'2015-04-20',nivel:'primaria',grado:6,seccion:'B'
      }],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{
        periodoAcademico:'2026-II',estado:'activo',fechaInicio:'2026-08-01'
      }],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[{
        idAsignacion:301,nrcCurso:1101,idDocente:3
      }],[]];
      if(sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula'))return [[{
        idMatricula:12,nrcCurso:1101,estado:'retirada'
      }],[]];
      if(sql.startsWith('INSERT INTO matricula'))inserted=true;
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    ...ubicacionValida,
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2026-II'
  });
  assert.equal(result.matriculas[0].id,12);
  assert.equal(inserted,false);
  assert.ok(statements.some(item=>item.sql.startsWith('UPDATE matricula')&&
    item.sql.includes("estado = 'activa'")&&item.values[5]===12));
});

test('valida la edad al inicio del periodo y permite al alumno que cumple años después de registrarse', async () => {
  let committed=false;
  const connection={
    async beginTransaction(){},
    async commit(){committed=true;},
    async rollback(){},
    release(){},
    async query(sql){
      if(sql.startsWith('SELECT idAlumno'))return [[{
        idAlumno:7,fechaNacimiento:'2020-12-15',nivel:'primaria',grado:1,seccion:'A'
      }],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{
        periodoAcademico:'2027-I',estado:'activo',fechaInicio:'2027-03-01'
      }],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[{
        idAsignacion:301,nrcCurso:1101,idDocente:3
      }],[]];
      if(sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula'))return [[],[]];
      if(sql.startsWith('INSERT INTO matricula'))return [{insertId:15},[]];
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    nivel:'primaria',
    grado:1,
    seccion:'A',
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2027-I'
  });
  assert.equal(committed,true);
  assert.equal(result.matriculas[0].id,15);
});

test('no matricula si el periodo carece de fecha de inicio', async () => {
  const statements=[];
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql){
      statements.push(sql);
      if(sql.startsWith('SELECT idAlumno'))return [[{
        idAlumno:7,fechaNacimiento:'2015-04-20',nivel:'primaria',grado:6,seccion:'B'
      }],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{
        periodoAcademico:'2026-II',estado:'activo',fechaInicio:null
      }],[]];
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    ...ubicacionValida,
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2026-II'
  });
  assert.equal(result.status,400);
  assert.match(result.error,/fecha de inicio/);
  assert.equal(statements.some(sql=>sql.startsWith('INSERT INTO matricula')),false);
});

test('una matrícula en periodo cerrado no cambia la ubicación académica actual del alumno', async () => {
  const statements=[];
  const connection={
    async beginTransaction(){},
    async commit(){},
    async rollback(){},
    release(){},
    async query(sql){
      statements.push(sql);
      if(sql.startsWith('SELECT idAlumno'))return [[{
        idAlumno:7,fechaNacimiento:'2015-04-20',nivel:'primaria',grado:6,seccion:'B'
      }],[]];
      if(sql.startsWith('SELECT periodoAcademico'))return [[{
        periodoAcademico:'2025-II',estado:'cerrado',fechaInicio:'2025-08-01'
      }],[]];
      if(sql.startsWith('SELECT nivel, grado, seccion FROM matricula'))return [[],[]];
      if(sql.startsWith('SELECT nrcCurso FROM curso'))return [[{nrcCurso:1101}],[]];
      if(sql.startsWith('SELECT idAsignacion, nrcCurso, idDocente FROM asignacion_docente'))return [[{
        idAsignacion:301,nrcCurso:1101,idDocente:3
      }],[]];
      if(sql.startsWith('SELECT idMatricula, nrcCurso, estado FROM matricula'))return [[],[]];
      if(sql.startsWith('INSERT INTO matricula'))return [{insertId:16},[]];
      return [{affectedRows:1},[]];
    }
  };
  const result=await registrarMatricula({getConnection:async()=>connection},{
    idAlumno:7,
    nivel:'primaria',
    grado:5,
    seccion:'A',
    cursos:[{nrcCurso:1101,idAsignacion:301}],
    periodoAcademico:'2025-II'
  });
  assert.equal(result.ubicacionAlumnoActualizada,false);
  assert.equal(statements.some(sql=>sql.startsWith('UPDATE alumno')),false);
  assert.equal(result.matriculas[0].grado,5);
});
