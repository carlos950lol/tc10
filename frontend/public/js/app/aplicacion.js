document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'&&event.key!==' ')return;
  if(!(event.target instanceof Element))return;
  const control=event.target.closest('[role="button"],[role="checkbox"],[role="switch"]');
  if(!control||control.tagName==='BUTTON'||control.getAttribute('aria-disabled')==='true')return;
  event.preventDefault();
  control.click();
});

async function doLogout(){
  try{
    await fetch(CFG.apiUrl+'/api/logout',{method:'POST'});
  }catch(error){
    console.error('No se pudo cerrar la sesión en el servidor.',error);
  }
  clearCachedDataForCurrentUser();
  CU=null;allStudents=[];allSectionStudents=[];allGrades=[];allTasks=[];allAttendance=[];allMatriculas=[];allReclamos=[];allRegistros=[];
  ['login-screen','portal-screen'].forEach((id,i)=>{document.getElementById(id).classList.toggle('active',i===0);});
  document.title='Acceso | Academia Decam';
  document.getElementById('login-email').value='';
  document.getElementById('login-pass').value='';
}

async function initPortal(){
  try{
    await Promise.all([loadPortalMarkup(),loadPortalScripts(),loadPortalStyles()]);
  }catch(error){
    showPortalLoadError(error);
    return;
  }
  await loadDataStore();
  void checkApiConnection();
  loadTablerIcons();
  document.getElementById('login-screen').classList.remove('active');
  document.getElementById('portal-screen').classList.add('active');
  document.getElementById('school-name-login').textContent=CFG.name;
  document.getElementById('school-name-sb').textContent=CFG.name;
  const now=new Date();
  document.getElementById('dash-date').textContent=now.toLocaleDateString('es-MX',{weekday:'long',year:'numeric',month:'long',day:'numeric'}).replace(/^\w/,c=>c.toUpperCase());
  document.getElementById('att-date').value=now.toISOString().split('T')[0];
  applyRoleUI();buildSidebar();buildDashboard();if(CU.role==='student')renderStudentDashboard();buildSchedule();buildDirectorio();buildProfile();populateSelects();
  configureRegistrationTypeOptions();
  toggleRegistroAlumnoFields();
  if(CU.role==='jefe')await loadAcademicManagementData();
  if(CU.role==='registrador')await loadRegistrationOptions();
  if(CU.role==='teacher'){
    await loadAcademicAssignments();
    setupTaskFilters();
    if(academicAssignments.length){
      document.getElementById('att-assignment-filter').value=String(academicAssignments[0].idAsignacion);
      document.getElementById('grades-assignment-filter').value=String(academicAssignments[0].idAsignacion);
      await loadAttGroup();
      await loadGradesAssignment();
    }
  }
  showPage('dashboard');
}

function loadTablerIcons(){
  if(document.getElementById('tabler-icons-stylesheet'))return;
  const stylesheet=document.createElement('link');
  stylesheet.id='tabler-icons-stylesheet';
  stylesheet.rel='stylesheet';
  stylesheet.href='https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/dist/tabler-icons-outline.min.css';
  document.head.append(stylesheet);
}

function applyRoleUI(){
  const isT=CU.role==='teacher';
  const isS=CU.role==='student';
  const isJ=CU.role==='jefe';
  const isR=CU.role==='registrador';
  const isAdm=isJ||isR;
  const stats=dashboardStats;
  document.querySelectorAll('.teacher-only').forEach(el=>el.style.display=isT?'':'none');
  document.querySelectorAll('.admin-only').forEach(el=>el.style.display=isAdm?'':'none');
  document.querySelectorAll('.jefe-only').forEach(el=>el.style.display=isJ?'':'none');
  document.querySelectorAll('.registrador-only').forEach(el=>el.style.display=isR?'':'none');
  document.getElementById('nlbl-cal').textContent=isT?'Calificaciones':'Mis Calificaciones';
  document.getElementById('nlbl-att').textContent=isT?'Asistencia':'Mi Asistencia';
  document.getElementById('nlbl-tasks').textContent=isT?'Tareas':'Mis Tareas';
  document.getElementById('att-teacher-view').style.display=isT?'block':'none';
  document.getElementById('att-student-view').style.display=(!isT&&isS)?'block':'none';
  document.getElementById('tasks-restrict-notice').style.display=isT?'none':'flex';
  document.getElementById('tasks-tabs').style.display=isT?'none':'flex';
  document.getElementById('task-teacher-filters').style.display=isT?'flex':'none';
  document.getElementById('horario-restrict').style.display=(isS)?'flex':'none';
  document.getElementById('cal-restrict-notice').style.display=isT?'none':'flex';
  document.getElementById('att-pg-title').innerHTML=isT?'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>Control de Asistencia':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><polyline points="9 16 11 18 15 14"/></svg>Mi Asistencia';
  document.getElementById('att-pg-sub').textContent=isT?'Registro diario por sección':'Tu historial de asistencia';
  document.getElementById('tasks-pg-title').innerHTML=isT?'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg>Tareas y Evaluaciones':'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg>Mis Tareas';
  document.getElementById('tasks-pg-sub').textContent=isT?'Actividades de tus secciones':'Actividades pendientes y entregadas';
  document.getElementById('cal-title').innerHTML=isT?'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>Calificaciones':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/></svg>Mis Calificaciones';
  document.getElementById('cal-sub').textContent=isT?'Registro académico por sección':'Tu desempeño académico';
  // Nuevas secciones: Sección y Reclamo visibles para teacher y student
  const showSection = isT || isS || isJ;
  const showClaims = showSection || isJ;
  document.getElementById('nav-seccion').style.display = showSection ? '' : 'none';
  document.getElementById('nav-reclamo').style.display = showClaims ? '' : 'none';
  document.getElementById('nav-registro').style.display = isAdm ? '' : 'none';
  document.getElementById('nav-matricula').style.display = (isJ||isS) ? '' : 'none';
  // Para admin: ocultar nav items de teacher/student que no aplican
  if(isAdm){
    const hideForAdmin=['calificaciones','asistencia','tareas','alumnos','horario'];
    hideForAdmin.forEach(p=>{
      const ni=document.querySelector('.nav-item[data-page="'+p+'"]');
      if(ni) ni.style.display='none';
    });
    // Ocultar separador "Principal" y mostrar separador "Administración"
    document.querySelectorAll('.nav-sec').forEach(s=>{
      if(s.textContent.trim()==='Principal') s.style.display='none';
    });
  } else {
    const showForUser=['calificaciones','asistencia','tareas','horario'];
    showForUser.forEach(p=>{
      const ni=document.querySelector('.nav-item[data-page="'+p+'"]');
      if(ni) ni.style.display='';
    });
    document.querySelectorAll('.nav-sec').forEach(s=>{
      if(s.textContent.trim()==='Principal') s.style.display='';
    });
  }
  // Actualizar texto de sección según rol
  if(isT){
    document.getElementById('seccion-pg-title').innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg> Mi Sección';
    document.getElementById('seccion-pg-sub').textContent='Tus secciones asignadas y alumnos';
    document.getElementById('reclamo-pg-sub').textContent='Reclamos de tus alumnos';
    document.getElementById('reclamo-btn-text').textContent='Ver reclamos';
    document.getElementById('reclamo-create-btn').style.display='none';
  } else if(isS){
    document.getElementById('seccion-pg-title').innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg> Mi Sección';
    document.getElementById('seccion-pg-sub').textContent='Información de tu sección y compañeros';
    document.getElementById('reclamo-pg-sub').textContent='Envía y consulta tus reclamos';
    document.getElementById('reclamo-btn-text').textContent='Nuevo reclamo';
    document.getElementById('reclamo-create-btn').style.display='';
  } else if(isJ){
    document.getElementById('reclamo-pg-sub').textContent='Reclamos registrados por los alumnos';
    document.getElementById('reclamo-create-btn').style.display='none';
  }
  // Para jefe y registrador, ajustar datos perfil
  if(isAdm){
    document.getElementById('cal-restrict-notice').style.display='flex';
    document.getElementById('att-teacher-view').style.display='none';
    document.getElementById('att-student-view').style.display='none';
  }
}

function buildSidebar(){
  const isT=CU.role==='teacher';
  const avClass = isT?'av-t':(CU.role==='jefe'||CU.role==='registrador')?'av-admin':'av-s';
  document.getElementById('sidebar-user').innerHTML=`<div class="u-av ${avClass}">${CU.initials}</div><div style="min-width:0"><div class="u-name">${CU.name.split(' ').slice(0,2).join(' ')}</div><div class="u-role">${CU.roleLabel}</div></div>`;
}

function buildDashboard(){
  const isT=CU.role==='teacher';
  const isS=CU.role==='student';
  const isJ=CU.role==='jefe';
  const isR=CU.role==='registrador';
  const isAdm=isJ||isR;
  const stats=dashboardStats;
  const nm=CU.name.split(' ')[0]||CU.name;
  document.getElementById('dash-greeting').innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>Hola, ${nm}`;
  if(isT){
    document.getElementById('dash-stats').innerHTML=sc('si-blue','ti-users',stats.alumnos??allStudents.length,'Alumnos registrados')+sc('si-green','ti-clipboard-check',(stats.asistencia??0)+'%','Asistencia promedio')+sc('si-amber','ti-checklist',stats.tareas??allTasks.filter(t=>t.status==='pending'||t.status==='late').length,'Tareas por revisar')+sc('si-red','ti-user-x',stats.riesgo??allStudents.filter(s=>s.status==='En riesgo').length,'Alumnos en riesgo');
    document.getElementById('dash-quick').innerHTML=qb('ti-clipboard-list','Calificaciones','calificaciones')+qb('ti-user-check','Asistencia','asistencia')+qb('ti-users','Mis Alumnos','alumnos')+qb('ti-checklist','Tareas','tareas');
    document.getElementById('dash-left').innerHTML='<div class="card"><div class="card-header"><h2><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>Clases de hoy</h2></div><div class="empty-state" style="padding:28px"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg><h3>Sin clases programadas</h3><p>Configura tu horario para ver las clases del dia.</p></div></div>';
    document.getElementById('dash-right').innerHTML='<div class="card"><div class="card-header"><h2><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>Ultimas entregas</h2><button class="btn btn-sm" onclick="showPage(\'tareas\')">Ver todo</button></div><div class="empty-state" style="padding:28px"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg><h3>Sin entregas aun</h3><p>Las entregas de tareas apareceran aqui.</p></div></div>';
  } else if(isS) {
    const studentGrades=allGrades.map(g=>Number(g.grade)).filter(Number.isFinite);
    const studentAverage=studentGrades.length?Math.round(studentGrades.reduce((a,b)=>a+b,0)/studentGrades.length):0;
    const studentAttendance=Number(allStudents.find(s=>Number(s.idAlumno)===Number(CU.idAlumno))?.att)||0;
    const pendingTasks=allTasks.filter(t=>t.status==='pending'||t.status==='late').sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate)));
    document.getElementById('dash-stats').innerHTML=sc('si-green','ti-award',studentAverage,'Promedio general')+sc('si-blue','ti-checklist',pendingTasks.length,'Tareas pendientes')+sc('si-teal','ti-calendar-check',studentAttendance+'%','% Asistencia')+sc('si-amber','ti-star','—','Lugar en sección');
    document.getElementById('dash-quick').innerHTML=qb('ti-clipboard-list','Mis Calificaciones','calificaciones')+qb('ti-user-check','Mi Asistencia','asistencia')+qb('ti-checklist','Mis Tareas','tareas')+qb('ti-calendar-event','Horario','horario');
    document.getElementById('dash-left').innerHTML='<div class="card"><div class="card-header"><h2><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>Tareas proximas</h2><button class="btn btn-sm" onclick="showPage(\'tareas\')">Ver todas</button></div><div class="empty-state" style="padding:28px"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg><h3>Sin tareas pendientes</h3><p>Todo al dia!</p></div></div>';
    document.getElementById('dash-right').innerHTML='<div class="card"><div class="card-header"><h2><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>Mis materias</h2></div><div class="empty-state" style="padding:28px"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg><h3>Sin calificaciones aun</h3><p>Apareceran cuando tu maestro las registre.</p></div></div>';
  }
  // Dashboard para Jefe Académico
  if(isJ){
    document.getElementById('dash-stats').innerHTML=sc('si-blue','ti-users',stats.alumnos??allStudents.length,'Alumnos registrados')+sc('si-green','ti-checklist',allMatriculas.filter(m=>m.estado==='activa').length,'Matrículas activas')+sc('si-amber','ti-clipboard-check',new Set(allStudents.map(s=>s.sectionCode)).size,'Secciones activas')+sc('si-red','ti-alert-triangle',allReclamos.filter(r=>r.estado==='pendiente').length,'Reclamos pendientes');
    document.getElementById('dash-quick').innerHTML=qb('ti-users','Registro','registro')+qb('ti-clipboard-list','Matrícula','matricula')+qb('ti-home','Sección','seccion')+qb('ti-message-circle','Reclamos','reclamo');
    document.getElementById('dash-left').innerHTML='<div class="card"><div class="card-header"><h2>Panel Jefe Académico</h2></div><div class="card-pad"><p style="font-size:13px;color:var(--muted);line-height:1.6">Bienvenido al panel de Jefe Académico. Aquí puedes gestionar el <b>Registro</b> de alumnos y personal, administrar las <b>Matrículas</b>, revisar las <b>Secciones</b> y atender los <b>Reclamos</b>.</p><div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" onclick="showPage(\'registro\')">Ir a Registro</button><button class="btn btn-sm" onclick="showPage(\'matricula\')">Ir a Matríccula</button></div></div></div>';
    document.getElementById('dash-right').innerHTML='';
  }
  // Dashboard para Registrador
  if(isR){
    document.getElementById('dash-stats').innerHTML=sc('si-blue','ti-users',stats.alumnos??allStudents.length,'Alumnos matriculados')+sc('si-green','ti-clipboard-check',allMatriculas.length,'Matrículas este mes')+sc('si-amber','ti-checklist',stats.tareas??0,'Pendientes')+sc('si-teal','ti-home',new Set(allStudents.map(s=>s.sectionCode)).size,'Secciones');
    document.getElementById('dash-quick').innerHTML=qb('ti-users','Registro','registro')+qb('ti-user','Mi Perfil','perfil');
    document.getElementById('dash-left').innerHTML='<div class="card"><div class="card-header"><h2>Panel Registrador</h2></div><div class="card-pad"><p style="font-size:13px;color:var(--muted);line-height:1.6">Bienvenido al panel de Registrador. Gestiona el <b>Registro</b> de alumnos y personal, consulta las <b>Secciones</b> disponibles y atiende los <b>Reclamos</b>.</p><div style="display:flex;gap:10px;margin-top:14px"><button class="btn btn-primary btn-sm" onclick="showPage(\'registro\')">Ir a Registro</button></div></div></div>';
    document.getElementById('dash-right').innerHTML='';
  }
}

function renderStudentDashboard(){
  const pending=allTasks.filter(task=>task.status==='pending'||task.status==='late')
    .sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate))).slice(0,5);
  const courses=allMatriculas.filter(enrollment=>
    Number(enrollment.alumnoId)===Number(CU.idAlumno)&&enrollment.estado==='activa'
  );
  const taskContent=pending.length
    ?pending.map(task=>{
      const late=task.status==='late';
      return `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <strong>${escapeTaskHtml(task.title||'Tarea')}</strong>
          <span class="badge ${late?'b-danger':'b-warning'}">${late?'Atrasada':'Pendiente'}</span>
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px">${escapeTaskHtml(task.subject||'General')} · Vence ${escapeTaskHtml(formatTaskDate(task.dueDate))}</div>
      </div>`;
    }).join('')
    :'<div class="empty-state" style="padding:20px"><h3>No tienes tareas pendientes</h3></div>';
  const courseContent=courses.length
    ?courses.map(course=>`<div style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="font-size:13px;font-weight:600;color:var(--navy)">${escapeTaskHtml(course.curso||'Curso')}</div>
      <div style="font-size:12px;color:var(--muted)">${escapeTaskHtml(course.docente||'Docente sin asignar')} · ${escapeTaskHtml(formatAcademicSection(course.nivel,course.grado,course.seccionLetra))} · ${escapeTaskHtml(course.anio||'')}</div>
    </div>`).join('')
    :'<div class="empty-state" style="padding:20px"><h3>No tienes matrículas activas</h3></div>';
  document.getElementById('dash-left').innerHTML=`<div class="card">
    <div class="card-header"><h2>Tareas pendientes</h2><button class="btn btn-sm" onclick="showPage('tareas')">Ver todas</button></div>
    <div class="card-pad">${taskContent}</div>
  </div>`;
  document.getElementById('dash-right').innerHTML=`<div class="card">
    <div class="card-header"><h2>Mis materias</h2></div>
    <div class="card-pad">${courseContent}</div>
  </div>`;
}

const SVGS={
  'ti-users':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  'ti-clipboard-check':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/><polyline points="9 12 11 14 15 10"/></svg>',
  'ti-checklist':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg>',
  'ti-user-x':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="17" y1="8" x2="23" y2="14"/><line x1="23" y1="8" x2="17" y2="14"/></svg>',
  'ti-award':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/></svg>',
  'ti-star':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  'ti-calendar-check':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><polyline points="9 16 11 18 15 14"/></svg>',
  'ti-clipboard-list':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="2"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>',
  'ti-user-check':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>',
  'ti-calendar-event':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>',
  'ti-circle-check':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>',
  'ti-circle-x':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  'ti-clock':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  'ti-chart-pie':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
  'ti-layout-dashboard':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
  'ti-books':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  'ti-inbox':'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
};
function svgIcon(name){return SVGS[name]||'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';}
function sc(ic,icon,val,label){return '<div class="stat-card"><div class="stat-icon '+ic+'">'+svgIcon(icon)+'</div><div class="stat-val">'+val+'</div><div class="stat-label">'+label+'</div></div>';}
function qb(icon,label,page){return '<div class="quick-btn" role="button" tabindex="0" onclick="showPage(\''+page+'\')"><span class="qi" aria-hidden="true">'+svgIcon(icon)+'</span><span class="ql">'+label+'</span></div>';}

function loadAttGroup(){
  if(CU&&CU.role==='teacher')return loadAssignedAttendance();
  const section=document.getElementById('att-assignment-filter').value;
  const students=allStudents.filter(s=>!section||s.sectionCode===section);
  const tb=document.getElementById('att-tbody');
  if(!section){tb.innerHTML='<tr><td colspan="6"><div class="empty-state"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><h3>Selecciona una sección</h3></div></td></tr>';return;}
  if(!students.length){tb.innerHTML='<tr><td colspan="6"><div class="empty-state"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><h3>Sin alumnos en esta sección</h3></div></td></tr>';return;}
  tb.innerHTML=students.map((s,i)=>'<tr><td>'+(i+1)+'</td><td><div style="display:flex;align-items:center;gap:8px">'+av(s.initials)+'<span class="td-bold">'+s.name+'</span></div></td><td><div class="att-rg"><button class="att-r sel-p" aria-label="Marcar como presente" aria-pressed="true" onclick="setAtt(this,\'P\')">P</button><button class="att-r" aria-label="Marcar como ausente" aria-pressed="false" onclick="setAtt(this,\'A\')">A</button><button class="att-r" aria-label="Marcar como tarde" aria-pressed="false" onclick="setAtt(this,\'L\')">T</button></div></td><td><div class="bar-wrap"><div class="bar-track"><div class="bar-fill bf-ex" style="width:'+(s.att||95)+'%"></div></div><span>'+(s.att||95)+'%</span></div></td><td>0</td><td><span class="badge b-success">Normal</span></td></tr>').join('');
}
async function loadAssignedAttendance(){
  const assignmentId=document.getElementById('att-assignment-filter').value;
  const tb=document.getElementById('att-tbody');
  if(!assignmentId){
    tb.innerHTML='<tr><td colspan="6"><div class="empty-state"><h3>Selecciona una asignación</h3><p>Elige curso, grado y año académico.</p></div></td></tr>';
    return;
  }
  const fecha=document.getElementById('att-date').value;
  try{
    const response=await fetch(`${CFG.apiUrl}/api/asistencia/alumnos?idAsignacion=${encodeURIComponent(assignmentId)}&fecha=${encodeURIComponent(fecha)}`);
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudo cargar la lista de asistencia.');
    if(!result.length){
      tb.innerHTML='<tr><td colspan="6"><div class="empty-state"><h3>No hay alumnos matriculados en esta asignación</h3></div></td></tr>';
      return;
    }
    tb.innerHTML=result.map((student,index)=>{
      const stateMap={presente:'P',falta:'A',tardanza:'L'};
      const selected=stateMap[student.estadoAsistencia]||'';
      const btn=(value,label)=>`<button class="att-r ${selected===value?({P:'sel-p',A:'sel-a',L:'sel-l'}[value]):''}" aria-label="Marcar como ${label}" aria-pressed="${selected===value}" onclick="setAtt(this,'${value}')">${value==='L'?'T':value}</button>`;
      return `<tr data-alumno-id="${student.idAlumno}"><td>${index+1}</td><td><span class="td-bold">${student.nombre} ${student.apellido}</span></td><td><div class="att-rg">${btn('P','presente')}${btn('A','ausente')}${btn('L','tarde')}</div></td><td>—</td><td>—</td><td><span class="badge b-gray">${formatAcademicSection(student.nivel,student.grado,student.seccion)}</span></td></tr>`;
    }).join('');
  }catch(error){
    console.error('No se pudo cargar la lista de asistencia.',error);
    showToast(error.message||'No se pudo cargar la lista de asistencia.');
  }
}
function markAll(v){document.querySelectorAll('#att-tbody .att-rg').forEach(g=>{const buttons=g.querySelectorAll('.att-r');buttons.forEach(b=>{b.classList.remove('sel-p','sel-a','sel-l');b.setAttribute('aria-pressed','false');});const t=buttons[v==='P'?0:v==='A'?1:2];if(t){t.classList.add(v==='P'?'sel-p':v==='A'?'sel-a':'sel-l');t.setAttribute('aria-pressed','true');}});}
function setAtt(btn,v){const g=btn.parentElement;g.querySelectorAll('.att-r').forEach(b=>{b.classList.remove('sel-p','sel-a','sel-l');b.setAttribute('aria-pressed','false');});btn.classList.add(v==='P'?'sel-p':v==='A'?'sel-a':'sel-l');btn.setAttribute('aria-pressed','true');}
async function saveAttendance(){
  const idAsignacion=Number(document.getElementById('att-assignment-filter').value);
  const fecha=document.getElementById('att-date').value;
  const rows=Array.from(document.querySelectorAll('#att-tbody tr[data-alumno-id]'));
  if(!idAsignacion||!fecha||!rows.length){showToast('Selecciona una asignación con alumnos antes de guardar.');return;}
  if(rows.some(row=>!row.querySelector('.att-r[aria-pressed="true"]'))){
    showToast('Marca la asistencia de cada alumno antes de guardar.');
    return;
  }
  const statusMap={P:'presente',A:'falta',L:'tardanza'};
  const registros=rows.map(row=>{
    const selected=row.querySelector('.att-r[aria-pressed="true"]');
    const value=selected?.textContent.trim()==='T'?'L':selected?.textContent.trim();
    return {idAlumno:Number(row.dataset.alumnoId),estado:statusMap[value]};
  });
  try{
    const response=await fetch(CFG.apiUrl+'/api/asistencia',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({idAsignacion,fecha,registros})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudieron guardar las asistencias.');
    showToast('Asistencia guardada correctamente.');
    await loadAttGroup();
  }catch(error){
    console.error('No se pudo guardar la asistencia.',error);
    showToast(error.message||'No se pudieron guardar las asistencias.');
  }
}
async function loadAttendanceHistory(){
  const idAsignacion=document.getElementById('att-assignment-filter').value;
  const target=document.getElementById('att-history-body');
  if(!idAsignacion){showToast('Selecciona una asignación.');return;}
  try{
    const response=await fetch(`${CFG.apiUrl}/api/asistencia?idAsignacion=${encodeURIComponent(idAsignacion)}`);
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudo consultar el historial.');
    target.replaceChildren();
    if(!result.length){
      const row=target.insertRow();row.insertCell().colSpan=4;row.cells[0].textContent='No hay asistencias anteriores.';
      return;
    }
    result.forEach(record=>{
      const row=target.insertRow();
      [record.fecha,`${record.nombre} ${record.apellido}`,record.nombreCurso,record.estado].forEach(value=>{
        row.insertCell().textContent=String(value||'');
      });
    });
  }catch(error){
    console.error('No se pudo consultar el historial de asistencia.',error);
    showToast(error.message||'No se pudo consultar el historial.');
  }
}

function buildStudentAttCalendar(){
  const now=new Date();const y=now.getFullYear(),m=now.getMonth();
  const title=now.toLocaleDateString('es-MX',{month:'long',year:'numeric'}).replace(/^\w/,c=>c.toUpperCase());
  document.getElementById('att-cal-title').textContent=title;
  const days=['Dom','Lun','Mar','Mie','Jue','Vie','Sab'];
  const fd=new Date(y,m,1).getDay(),dim=new Date(y,m+1,0).getDate(),tod=now.getDate();
  const monthPrefix=`${y}-${String(m+1).padStart(2,'0')}`;
  const monthlyRecords=allAttendance.filter(record=>String(record.fecha||'').slice(0,7)===monthPrefix);
  const recordsByDay=new Map();
  monthlyRecords.forEach(record=>{
    const day=Number(String(record.fecha).slice(8,10));
    if(!Number.isInteger(day)||day<1||day>dim)return;
    if(!recordsByDay.has(day))recordsByDay.set(day,[]);
    recordsByDay.get(day).push(String(record.estado||'').toLowerCase());
  });
  let h=days.map(d=>'<div class="att-lbl">'+d+'</div>').join('');
  for(let i=0;i<fd;i++)h+='<div class="att-empty"></div>';
  for(let d=1;d<=dim;d++){
    const statuses=recordsByDay.get(d)||[];
    const className=statuses.includes('falta')?'att-a':statuses.includes('tardanza')?'att-l':statuses.includes('presente')?'att-p':'att-empty';
    const label=statuses.length?statuses.join(', '):'Sin registro';
    h+=`<div class="att-day ${className}" title="${escapeTaskHtml(label)}">${d}</div>`;
  }
  document.getElementById('att-calendar').innerHTML=h;
  const recordedDays=recordsByDay.size;
  const absenceDays=[...recordsByDay.values()].filter(statuses=>statuses.includes('falta')).length;
  const tardyDays=[...recordsByDay.values()].filter(statuses=>statuses.includes('tardanza')).length;
  const attendancePercent=monthlyRecords.length
    ?Math.round(100*monthlyRecords.filter(record=>['presente','tardanza'].includes(String(record.estado||'').toLowerCase())).length/monthlyRecords.length)
    :0;
  document.getElementById('att-student-stats').innerHTML=sc('si-green','ti-circle-check',recordedDays,'Días registrados')+sc('si-red','ti-circle-x',absenceDays,'Días con falta')+sc('si-amber','ti-clock',tardyDays,'Días con tardanza')+sc('si-teal','ti-chart-pie',attendancePercent+'%','% Asistencia');
}

function renderTasks(){
  const isT=CU.role==='teacher';
  const gradeFilter=document.getElementById('task-grade-filter')?.value||'';
  const sectionFilter=document.getElementById('task-section-filter')?.value||'';
  const tasks=allTasks.filter(t=>
    (!isT||((!gradeFilter||t.gradeCode===gradeFilter)&&(!sectionFilter||t.section===sectionFilter)))&&
    (isT||taskFilter==='all'||t.status===taskFilter)
  );
  const el=document.getElementById('tasks-list');
  if(!tasks.length){const msg=taskFilter==='late'?'Sin tareas atrasadas!':taskFilter==='done'?'Sin tareas entregadas.':'Sin tareas registradas.';el.innerHTML='<div class="empty-state"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg><h2>'+msg+'</h2></div>';return;}
  el.innerHTML=tasks.map(t=>{
    const statusClass=t.status==='late'?'b-danger':t.status==='done'?'b-success':'b-info';
    const statusLabel=t.status==='late'?'Atrasada':t.status==='done'?'Entregada':'Pendiente';
    const dueLabel=escapeTaskHtml(formatTaskDate(t.dueDate));
    const title=escapeTaskHtml(t.title||'');
    const details=escapeTaskHtml(`${t.subject||'General'} - ${t.type||'Tarea'}`);
    const description=t.description?`<div class="task-meta">${escapeTaskHtml(t.description)}</div>`:'';
    const submittedAt=t.submittedAt?`<div class="task-meta">Entrega registrada: ${escapeTaskHtml(new Date(t.submittedAt).toLocaleString('es-MX'))}</div>`:'';
    if(isT){
      return `<button type="button" class="task-item task-item-button" onclick="openTaskSubmissions(${Number(t.id)})" aria-label="Ver entregas de ${title}">
        <div style="flex:1;text-align:left"><div class="task-title">${title}</div><div class="task-meta">${details} · ${escapeTaskHtml(formatAcademicSection(t.level,t.grade,t.section))} · ${escapeTaskHtml(t.period||'')}</div>${description}</div>
        <span class="task-due due-soon">Límite: ${dueLabel}</span><span class="badge b-info">Ver entregas</span>
      </button>`;
    }
    const canSubmit=t.status!=='done'&&!t.submittedAt;
    const submittedLate=t.status==='late'&&Boolean(t.submittedAt);
    return `<div class="task-item"><div style="flex:1"><div class="task-title">${title}</div><div class="task-meta">${details} · ${escapeTaskHtml(t.period||'')}</div>${description}${submittedAt}</div>
      <span class="task-due ${t.status==='late'?'due-late':t.status==='done'?'due-ok':'due-soon'}">Límite: ${dueLabel}</span>
      <span class="badge ${statusClass}">${submittedLate?'Atrasada · entregada':statusLabel}</span>
      ${canSubmit?`<button type="button" class="btn btn-sm btn-primary" onclick="submitTask(${Number(t.id)},this)">Marcar como entregada</button>`:''}</div>`;
  }).join('');
}
function filterTasks(f,btn){taskFilter=f;document.querySelectorAll('#tasks-tabs .tab-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');renderTasks();}
function escapeTaskHtml(value){return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));}
function formatTaskDate(value){
  const date=String(value||'').slice(0,10);
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match?`${match[3]}/${match[2]}/${match[1]}`:date;
}
function setupTaskFilters(){
  const grades=[...new Map(academicAssignments.map(item=>[`${item.nivel}:${item.grado}`,item])).values()];
  const sections=[...new Set(academicAssignments.map(item=>item.seccion))]
    .sort((left,right)=>left.localeCompare(right,'es'));
  document.getElementById('task-grade-filter').innerHTML='<option value="">Todos los grados</option>'+grades.map(item=>{
    const level=item.nivel==='primaria'?'Primaria':'Secundaria';
    const value=`${item.nivel}:${item.grado}`;
    return `<option value="${escapeTaskHtml(value)}">${level} ${escapeTaskHtml(item.grado)}°</option>`;
  }).join('');
  document.getElementById('task-section-filter').innerHTML='<option value="">Todas las secciones</option>'+sections.map(section=>
    `<option value="${escapeTaskHtml(section)}">Sección ${escapeTaskHtml(section)}</option>`
  ).join('');
  document.getElementById('task-assignment-sel').innerHTML='<option value="">Seleccionar...</option>'+academicAssignments.map(item=>
    `<option value="${Number(item.idAsignacion)}">${escapeTaskHtml(item.nombreCurso)} · ${escapeTaskHtml(formatAcademicSection(item.nivel,item.grado,item.seccion))} (${escapeTaskHtml(item.periodoAcademico)})</option>`
  ).join('');
}
async function publishTask(){
  const payload={
    titulo:document.getElementById('a11y-tareas-titulo').value.trim(),
    tipo:document.getElementById('a11y-tareas-tipo').value,
    idAsignacion:Number(document.getElementById('task-assignment-sel').value),
    fechaEntrega:document.getElementById('a11y-tareas-fecha-limite').value,
    descripcion:document.getElementById('a11y-tareas-instrucciones').value.trim()
  };
  try{
    const response=await fetch(CFG.apiUrl+'/api/tarea',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudo publicar la tarea.');
    await loadDataStore();
    closeModal('modal-new-task');
    document.getElementById('a11y-tareas-titulo').value='';
    document.getElementById('a11y-tareas-instrucciones').value='';
    renderTasks();
    showToast('Tarea publicada.');
  }catch(error){showToast(error.message||'No se pudo publicar la tarea.');}
}
async function submitTask(taskId,button){
  button.disabled=true;
  try{
    const response=await fetch(`${CFG.apiUrl}/api/tarea/${taskId}/entrega`,{method:'POST'});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudo registrar la entrega.');
    await loadDataStore();
    renderTasks();
    showToast('Tu entrega quedó registrada.');
  }catch(error){button.disabled=false;showToast(error.message||'No se pudo registrar la entrega.');}
}
async function openTaskSubmissions(taskId){
  const title=document.getElementById('task-submissions-title');
  const content=document.getElementById('task-submissions-content');
  content.innerHTML='<p>Cargando estado de entregas...</p>';
  openModal('modal-task-submissions');
  try{
    const response=await fetch(`${CFG.apiUrl}/api/tarea/${taskId}/entregas`);
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'No se pudo consultar la tarea.');
    title.textContent=`${result.tarea.titulo} · Entregas`;
    if(!result.alumnos.length){content.innerHTML='<div class="empty-state"><h3>Sin alumnos matriculados</h3></div>';return;}
    content.innerHTML=`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr><th>Alumno</th><th>Estado</th><th>Fecha de entrega</th></tr></thead><tbody>${result.alumnos.map(student=>{
      const status=student.estadoAlumno;
      const statusLabel=status==='entregada'?'Entregada':status==='atrasada'?'Atrasada':'Pendiente';
      const badge=status==='entregada'?'b-success':status==='atrasada'?'b-danger':'b-warning';
      const submitted=student.fechaEntregaReal?new Date(student.fechaEntregaReal).toLocaleString('es-MX'):'—';
      return `<tr><td>${escapeTaskHtml(`${student.nombre} ${student.apellido}`)}</td><td><span class="badge ${badge}">${statusLabel}</span></td><td>${escapeTaskHtml(submitted)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }catch(error){content.innerHTML=`<p class="login-error" style="display:block">${escapeTaskHtml(error.message||'No se pudo consultar la tarea.')}</p>`;}
}

function filterStudents(q){
  const section=document.getElementById('students-section-filter').value;
  const sf=document.getElementById('students-status-filter').value;
  const f=allStudents.filter(s=>(!q||s.name.toLowerCase().includes(q.toLowerCase()))&&(!section||s.sectionCode===section)&&(!sf||s.status===sf));
  document.getElementById('students-count').textContent=f.length+' alumno'+(f.length!==1?'s':'');
  const tb=document.getElementById('students-tbody');
  if(!f.length){tb.innerHTML='<tr><td colspan="8"><div class="empty-state"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><h3>Sin resultados</h3></div></td></tr>';return;}
  tb.innerHTML=f.map((s,i)=>{const bc=s.status==='Excelente'?'b-success':s.status==='Bien'?'b-info':s.status==='Regular'?'b-warning':'b-danger';
    return '<tr><td>'+(i+1)+'</td><td><div style="display:flex;align-items:center;gap:8px">'+av(s.initials)+'<span class="td-bold">'+s.name+'</span></div></td><td><span class="badge b-gray">'+s.section+'</span></td><td><div class="bar-wrap"><div class="bar-track"><div class="bar-fill '+getBar(s.avg)+'" style="width:'+(s.avg?s.avg*5:0)+'%"></div></div><b>'+(s.avg??'—')+'</b></div></td><td>'+(s.att??'—')+'%</td><td>'+(s.pending===0?'<span class="badge b-success">Al dia</span>':'<span class="badge b-warning">'+s.pending+' pend.</span>')+'</td><td><span class="badge '+bc+'">'+(s.status||'Sin datos')+'</span></td><td style="font-size:12px;color:var(--info)">'+(s.parentPhone||'—')+'</td></tr>';
  }).join('');
}

function buildSchedule(){
  document.getElementById('schedule-grid').innerHTML=
    '<div class="empty-state" style="grid-column:1/-1"><h3>Horario no configurado</h3><p>No hay clases programadas para mostrar.</p></div>';
}

function buildDirectorio(){
  document.getElementById('directorio').innerHTML=CFG.directorio.map((d,i,a)=>'<div style="display:flex;justify-content:space-between;font-size:13px;padding:7px 0;'+(i<a.length-1?'border-bottom:1px solid var(--border)':'')+'"><span style="color:var(--muted)"><i class="ti '+d.icon+'" style="margin-right:6px"></i>'+d.label+'</span><span style="font-weight:600;color:var(--navy)">'+d.val+'</span></div>').join('');
}

function buildProfile(){
  const isT=CU.role==='teacher';
  const isS=CU.role==='student';
  const student=allStudents.find(item=>Number(item.idAlumno)===Number(CU.idAlumno));
  const profileRecord=isT
    ?allRegistros.find(item=>item.id===`docente-${CU.idDocente}`)
    :isS?allRegistros.find(item=>item.id===`alumno-${CU.idAlumno}`):null;
  const enrollments=isS
    ?allMatriculas.filter(item=>Number(item.alumnoId)===Number(CU.idAlumno)&&item.estado==='activa')
    :[];
  const profileSection=isT
    ?[...new Set(allStudents.map(item=>item.section).filter(Boolean))].join(', ')
    :isS?student?.section||'Sin sección':'';
  document.getElementById('profile-hero-section').innerHTML=`<div class="profile-hero"><div class="ph-av ${isT?'av-t':'av-s'}">${escapeTaskHtml(CU.initials)}</div><div style="position:relative;z-index:1"><div class="ph-name">${escapeTaskHtml(CU.name)}</div><div class="ph-info">${escapeTaskHtml(CU.roleLabel)}${profileSection?' - '+escapeTaskHtml(profileSection):''}</div><div class="ph-badges"><span class="ph-badge">${escapeTaskHtml(CU.email)}</span><span class="ph-badge">${escapeTaskHtml(CFG.name)}</span></div></div></div>`;
  const teachers=[...new Set(enrollments.map(item=>item.docente).filter(Boolean))];
  const fields=isT
    ?[['Nombre completo',CU.name],['Correo',CU.email],['DNI',profileRecord?.dni||'No registrado'],['Teléfono',profileRecord?.tel||'No registrado'],['Secciones',profileSection||'Sin asignaciones']]
    :isS
      ?[['Nombre completo',CU.name],['Correo',CU.email],['DNI',profileRecord?.dni||'No registrado'],['Matrículas activas',enrollments.length],['Sección',profileSection],['Docentes',teachers.join(', ')||'Sin docentes asignados']]
      :[['Nombre completo',CU.name],['Correo',CU.email],['Rol',CU.roleLabel]];
  document.getElementById('profile-info-section').innerHTML=fields.map(([label,value])=>
    `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)"><span style="font-size:13px;color:var(--muted)">${escapeTaskHtml(label)}</span><span style="font-size:13px;font-weight:600;color:var(--navy)">${escapeTaskHtml(value)}</span></div>`
  ).join('');
}
async function changePassword(){
  const currentPassword=document.getElementById('a11y-perfil-contrasena-actual').value;
  const password=document.getElementById('a11y-perfil-nueva-contrasena').value;
  const confirmation=document.getElementById('a11y-perfil-confirmar').value;
  if(password.length<10||password.length>128){
    mostrarAvisoFormulario('profile-password-feedback','La contraseña debe tener entre 10 y 128 caracteres.');
    return;
  }
  if(password!==confirmation){
    mostrarAvisoFormulario('profile-password-feedback','La confirmación no coincide.');
    return;
  }
  const button=document.getElementById('profile-password-button');
  if(button)button.disabled=true;
  try{
    await academicRequest('/api/cambiar-contrasena','POST',{currentPassword,password});
    ['a11y-perfil-contrasena-actual','a11y-perfil-nueva-contrasena','a11y-perfil-confirmar']
      .forEach(id=>document.getElementById(id).value='');
    mostrarAvisoFormulario('profile-password-feedback','Contraseña actualizada.','success');
  }catch(error){
    mostrarAvisoFormulario('profile-password-feedback',error.message||'No se pudo actualizar la contraseña.');
  }finally{
    if(button)button.disabled=false;
  }
}

function populateSelects(){
  const opts=CFG.academicSections.map(section=>'<option value="'+section.value+'">'+section.label+'</option>').join('');
  ['grades-section-filter','students-section-filter','new-student-section','ag-section'].forEach(id=>{const el=document.getElementById(id);if(!el)return;const base=el.options[0]&&el.options[0].value===''?el.options[0].outerHTML:'';el.innerHTML=base+opts;});
  renderMatriculaAlumnoOptions();
}



function showPage(id){
  if(!CU){
    document.getElementById('portal-screen').classList.remove('active');
    document.getElementById('login-screen').classList.add('active');
    document.title='Acceso | Academia Decam';
    return;
  }
  if(id==='registro'&&!['jefe','registrador'].includes(CU.role)){id='dashboard';}
  if(id==='seccion'&&!['teacher','student','jefe'].includes(CU.role)){id='dashboard';}
  if(id==='reclamo'&&!['teacher','student','jefe'].includes(CU.role)){id='dashboard';}
  if(id==='matricula'&&!['jefe','student'].includes(CU.role)){id='dashboard';}
  // Redirigir admin a dashboard si intenta ver páginas de teacher/student
  if(CU&&(CU.role==='jefe'||CU.role==='registrador')){
    const blocked=['calificaciones','asistencia','tareas','alumnos','horario'];
    if(blocked.includes(id)){id='dashboard';}
  }
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n=>{n.classList.remove('active');n.removeAttribute('aria-current');});
  const el=document.getElementById('page-'+id);if(el)el.classList.add('active');
  const heading=el?.querySelector('h1')?.textContent.trim();
  document.title=heading?`${heading} | Academia Decam`:'Inicio | Academia Decam';
  const ni=document.querySelector('.nav-item[data-page="'+id+'"]');
  if(ni){ni.classList.add('active');ni.setAttribute('aria-current','page');}else{const d=document.querySelector('.nav-item[data-page="dashboard"]');if(d){d.classList.add('active');d.setAttribute('aria-current','page');}}
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('main-content').scrollTop=0;
  if(id==='asistencia'&&CU.role==='student')buildStudentAttCalendar();
  if(id==='calificaciones'){buildGradesHeader();renderGrades(allGrades);}
  if(id==='registro')renderRegistro();
  if(id==='seccion')buildSeccion();
  if(id==='reclamo')renderReclamos();
  if(id==='alumnos')filterStudents('');
  if(id==='tareas')renderTasks();
  if(id==='matricula'){
    const isStudent=CU.role==='student';
    document.getElementById('matricula-admin-view').style.display=isStudent?'none':'';
    document.getElementById('matricula-student-view').style.display=isStudent?'':'none';
    if(isStudent){
      void loadStudentEnrollmentOptions().catch(error=>{
        console.error('No se pudieron cargar las opciones de matrícula.',error);
        setStudentMatriculaMessage(error.message||'No se pudieron cargar las opciones de matrícula.',true);
      });
    }
    else renderMatriculaAlumnoOptions();
  }
}
function openModal(id){document.getElementById(id).classList.add('open');}
function closeModal(id){document.getElementById(id).classList.remove('open');}
document.addEventListener('click',event=>{
  if(!(event.target instanceof Element))return;
  const modal=event.target.closest('.modal-overlay');
  if(modal&&event.target===modal)modal.classList.remove('open');
});

function toggleSidebar(){document.getElementById('sidebar').classList.toggle('open');}

// ══════════════════════
// LOGOUT CONFIRM
// ══════════════════════
function askLogout(){
  document.getElementById('modal-logout').style.display='flex';
}
function cancelLogout(){
  document.getElementById('modal-logout').style.display='none';
}
function confirmLogout(){
  document.getElementById('modal-logout').style.display='none';
  showLogoutScreen();
}
function showLogoutScreen(){
  const screen=document.getElementById('loading-screen');
  const bar=document.getElementById('loading-bar');
  const msg=document.getElementById('loading-msg');
  const logoImg=document.getElementById('loading-logo');
  const sidebarLogo=document.querySelector('.sidebar-logo img');
  if(sidebarLogo)logoImg.src=sidebarLogo.src;
  screen.style.display='flex';
  setTimeout(()=>logoImg.style.opacity='1',50);
  msg.textContent='Cerrando sesion...';
  let pct=0;
  const interval=setInterval(()=>{
    pct+=4;
    bar.style.width=pct+'%';
    if(pct>=100){
      clearInterval(interval);
      setTimeout(()=>{
        screen.style.display='none';
        logoImg.style.opacity='0';
        bar.style.width='0%';
        msg.textContent='Iniciando sesion...';
        void doLogout().catch(error=>console.error('No se pudo completar el cierre de sesión.',error));
      },300);
    }
  },15);
}
