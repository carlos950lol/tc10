function fillLogin(email, role, password){
  document.getElementById('login-email').value = email;
  document.getElementById('login-pass').value = password;
  selectRole(role);
}
function selectRole(r){setCurrentRole(r);document.getElementById('tab-teacher').classList.toggle('active',r==='teacher');document.getElementById('tab-student').classList.toggle('active',r==='student');document.getElementById('tab-jefe').classList.toggle('active',r==='jefe');document.getElementById('tab-registrador').classList.toggle('active',r==='registrador');document.getElementById('login-error').style.display='none';}

const portalScriptSources=[
  '/js/shared/validaciones-registro.js',
  '/js/features/gestion-academica/gestion-academica.js',
  '/js/screens/calificaciones/calificaciones.js',
  '/js/app/aplicacion.js'
];
let portalScriptsPromise;
let portalMarkupPromise;
let portalStylesPromise;
let portalLoadErrorShown=false;
function loadPortalMarkup(){
  if(!portalMarkupPromise){
    portalMarkupPromise=(async()=>{
      const response=await fetch('/portal-fragments.html');
      if(!response.ok)throw new Error(`No se pudieron cargar las pantallas (${response.status}).`);
      const template=document.createElement('template');
      template.innerHTML=await response.text();
      const screens=template.content.querySelector('#portal-screen-fragments');
      const modals=template.content.querySelector('#portal-modal-fragments');
      if(!screens||!modals)throw new Error('La respuesta de pantallas del portal no es válida.');
      document.getElementById('main-content').append(...screens.childNodes);
      document.body.append(...modals.childNodes);
    })();
  }
  return portalMarkupPromise;
}
function loadPortalScripts(){
  if(!portalScriptsPromise){
    portalScriptsPromise=Promise.all(portalScriptSources.map(src=>new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=src;
      script.async=false;
      script.onload=resolve;
      script.onerror=()=>reject(new Error(`No se pudo cargar el módulo ${src}.`));
      document.body.appendChild(script);
    })));
  }
  return portalScriptsPromise;
}
function loadPortalStyles(){
  if(!portalStylesPromise){
    portalStylesPromise=new Promise((resolve,reject)=>{
      const stylesheet=document.createElement('link');
      stylesheet.rel='stylesheet';
      stylesheet.href='/css/estilos.css';
      stylesheet.onload=resolve;
      stylesheet.onerror=()=>reject(new Error('No se pudo cargar la hoja de estilos del portal.'));
      document.head.appendChild(stylesheet);
    });
  }
  return portalStylesPromise;
}
function showPortalLoadError(error){
  if(portalLoadErrorShown)return;
  portalLoadErrorShown=true;
  console.error('No se pudo cargar el portal.',error);
  const err=document.getElementById('login-error');
  err.style.display='block';
  err.textContent='No se pudo cargar el portal. Recarga la página para volver a intentarlo.';
}
function showLoadingScreen(callback){
  const screen=document.getElementById('loading-screen');
  const bar=document.getElementById('loading-bar');
  const msg=document.getElementById('loading-msg');
  const logoImg=document.getElementById('loading-logo');
  const logo=document.querySelector('.sidebar-logo img')||document.querySelector('.login-logo img');
  if(logo)logoImg.src=logo.src;
  screen.style.display='flex';
  setTimeout(()=>logoImg.style.opacity='1',50);
  const messages=['Verificando credenciales...','Cargando datos...','Preparando tu panel...','Listo!'];
  let pct=0;
  const interval=setInterval(()=>{
    pct+=2;
    bar.style.width=pct+'%';
    if(pct===20)msg.textContent=messages[1];
    if(pct===55)msg.textContent=messages[2];
    if(pct===85)msg.textContent=messages[3];
    if(pct>=100){
      clearInterval(interval);
      setTimeout(()=>{
        screen.style.display='none';
        logoImg.style.opacity='0';
        bar.style.width='0%';
        msg.textContent='Iniciando sesion...';
        callback();
      },400);
    }
  },18);
}
async function doLogin(){
  const em=document.getElementById('login-email').value.trim();
  const pw=document.getElementById('login-pass').value.trim();
  const err=document.getElementById('login-error');
  if(!em||!pw){err.style.display='block';err.textContent='Ingresa tu correo y contrasena.';return;}
  try{
    const response=await fetch(CFG.apiUrl+'/api/login',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:em,password:pw,role:currentRole})
    });
    const result=await response.json();
    if(!response.ok){
      err.style.display='block';
      err.textContent=result.error||'No fue posible validar la sesión. Verifica tus credenciales e inténtalo nuevamente.';
      return;
    }
    if(result.user.mustChangePassword){
      const newPassword=window.prompt('Por seguridad, debes establecer una nueva contraseña (mínimo 10 caracteres).');
      if(!newPassword){
        await fetch(CFG.apiUrl+'/api/logout',{method:'POST'});
        return;
      }
      const changeResponse=await fetch(CFG.apiUrl+'/api/cambiar-contrasena',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({password:newPassword})
      });
      const changeResult=await changeResponse.json();
      if(!changeResponse.ok){
        await fetch(CFG.apiUrl+'/api/logout',{method:'POST'});
        err.style.display='block';
        err.textContent=changeResult.error||'No se pudo actualizar la contraseña.';
        return;
      }
    }
    const roleLabels={teacher:'Maestro',student:'Alumno',jefe:'Jefe Académico',registrador:'Registrador'};
    const fullName=result.user.name||result.user.email;
    setCurrentUser({
      id:result.user.id,email:result.user.email,name:fullName,
      initials:fullName.split(/\s+/).map(part=>part[0]||'').join('').slice(0,2).toUpperCase(),
      role:result.user.role,roleLabel:roleLabels[result.user.role]||result.user.role,
      idAlumno:result.user.idAlumno,idDocente:result.user.idDocente
    });
  }catch(error){
    console.error('No se pudo establecer la sesión con el servidor.',error);
    err.style.display='block';
    err.textContent='No se pudo conectar con el servidor para validar la sesión.';
    return;
  }
  err.style.display='none';
  void Promise.all([loadPortalMarkup(),loadPortalScripts(),loadPortalStyles()]).catch(showPortalLoadError);
  showLoadingScreen(()=>{ void initPortal().catch(showPortalLoadError); });
}
document.getElementById('login-pass').addEventListener('keydown',event=>{
  if(event.key!=='Enter')return;
  void doLogin().catch(error=>{
    console.error('No se pudo completar el inicio de sesión.',error);
    const err=document.getElementById('login-error');
    err.style.display='block';
    err.textContent='No se pudo completar el inicio de sesión. Inténtalo nuevamente.';
  });
});
