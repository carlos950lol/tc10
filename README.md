# TC10 - Sistema Academico

Aplicacion web, API local y pruebas automatizadas con Selenium.

## Credenciales de prueba

Estas cuentas sirven para acceder al entorno de demostracion:

| Rol | Correo | Contraseña |
|---|---|---|
| Maestro demo | `prof@acadecam.edu.pe` | `decam2024` |
| Alumno demo | `alumno@acadecam.edu.pe` | `alumno2024` |
| Jefe académico demo | `jefe@acadecam.edu.pe` | `jefe2024` |
| Registrador demo | `registrador@acadecam.edu.pe` | `reg2024` |

Las cuentas de prueba adicionales precargadas usan la clave genérica `Prueba2026` y deben cambiarla en su primer inicio de sesión. Las altas nuevas reciben una clave temporal aleatoria, que se muestra una sola vez; no usan la clave genérica. No uses estas credenciales en un entorno real.

## Preparacion

1. Instala Node.js, Python, MySQL y Chrome o Edge.
2. Usa una base de datos de pruebas y ejecuta `sistema_academico.sql`. **El script elimina todas las tablas y sus datos en `sistema_academico` y las vuelve a crear**, cargando los datos demo. No lo ejecutes sobre una base con información que quieras conservar.
3. Copia `.env.example` a `.env` y configura las credenciales locales de MySQL.
4. Instala dependencias:

```powershell
npm install
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Ejecutar

Inicia la aplicacion:

```powershell
npm start
```

Abre `http://localhost:3001`. En otra terminal, ejecuta las pruebas:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

La pantalla inicial carga solo el acceso y la estructura del portal; las pantallas, modales, hoja de estilos general y módulos académicos se descargan después de iniciar sesión. Los estilos esenciales del acceso se incluyen en el HTML. El servidor negocia Brotli o gzip para HTML, CSS y JavaScript, y las imágenes de acceso usan versiones redimensionadas.

Para seleccionar Microsoft Edge:

```powershell
$env:SELENIUM_BROWSER = "edge"
.\.venv\Scripts\python.exe -m pytest -q
```

Los casos `mysql` verifican persistencia y requieren la base de datos con los datos de demostracion. Los casos `local` comprueban comportamiento del navegador y no afirman persistencia en MySQL, pero los flujos autenticados tambien necesitan la base porque el inicio de sesion valida las cuentas contra ella. `test_tc017_consulta_api_requiere_sesion` y `test_axe_accesibilidad_del_acceso` son las pruebas marcadas `mysql_optional`. Las capturas generadas durante las pruebas se guardan localmente y no se incluyen en el repositorio.

Estas son pruebas de navegador con Selenium, no pruebas unitarias. La suite incluye una auditoria Axe de la pantalla de acceso (WCAG 2.0/2.1 A/AA) y el TC026, un flujo integrado de tareas y evaluaciones que verifica estados de entrega, filtros de grado/seccion y el detalle docente. Cada caso crea y cierra su propia instancia del navegador; durante la limpieza se borran cookies y almacenamiento local.

GitHub Actions ejecuta `npm test` y los casos Selenium en Chrome headless al hacer push o abrir un pull request hacia `main`. El workflow crea una instancia desechable de MySQL 8, carga `sistema_academico.sql` y verifica la conexión antes de ejecutar Selenium; si MySQL no esta disponible, las pruebas autenticadas se omiten con el motivo indicado por `/api/salud`. El reporte JUnit, las capturas y los logs se descargan desde **Actions > ejecucion > Artifacts > evidencias-selenium**.

## Flujo de cursos y matrícula

La ubicacion de cada alumno se registra como nivel, grado y seccion: primaria tiene seis grados y secundaria cinco, cada uno con secciones A, B y C. La edad de referencia va de 6-7 años en primero de primaria a 16-17 años en quinto de secundaria. Un alumno puede matricularse en varios cursos. El catalogo demo contiene Matematicas, Comunicacion, Programacion y Educacion Fisica.

Un curso puede ser impartido por varios docentes, y cada docente queda asociado a un solo curso y a un nivel académico. El SQL general conserva intactas las cuatro cuentas demo originales, agrega 120 alumnos, 18 docentes de Primaria, 18 docentes con perfiles completos y cuentas de acceso de Secundaria, 2 jefes academicos y 4 registradores, y matricula a 110 de los alumnos nuevos en los cuatro cursos para el periodo `2026-II`. Los nombres y teléfonos de los perfiles de Secundaria son ficticios y reproducibles.

Al registrar un docente se elige Primaria o Secundaria. El sistema genera sus ofertas para todas las secciones existentes de ese nivel; los alumnos solo pueden consultar y escoger docentes de su propio nivel y sección. La matrícula guarda el identificador de esa oferta (`idAsignacion`), que vincula de forma inequívoca al docente, curso, sección y periodo y delimita las listas de alumnos, asistencias y calificaciones.

Para cada matricula activa de `2026-II`, el SQL conserva las notas existentes y completa tres evaluaciones demo con puntajes reproducibles de 12 a 20. Los alumnos sin matricula no reciben notas de cursos que no tienen inscritos.

Para actualizar una base existente sin reiniciarla, ejecuta una sola vez `migrations/2026-11-29-teacher-enrollment-choice.sql` antes de desplegar el código nuevo. La migración conserva matrículas, notas y promedios, agrega una segunda opción docente por oferta existente y no debe ejecutarse más de una vez.

Para registrar DNI y teléfono del personal, permitir apoderados compartidos entre alumnos y guardar el tipo de reclamo en una base existente, detén el API y ejecuta una sola vez `migrations/2026-12-01-personal-and-claims.sql`. Las instalaciones nuevas ya incluyen estos cambios en `sistema_academico.sql`.

Para activar las entregas por alumno en una base existente, después de las migraciones académicas, detén el API y ejecuta una sola vez `migrations/2026-12-01-task-submissions.sql` con tu cliente MySQL. La migración asocia las tareas actuales a sus ofertas, crea el registro individual de entregas y conserva los datos existentes. El alumno registra la entrega con un botón; esta versión no adjunta archivos. En instalaciones nuevas, `sistema_academico.sql` ya crea las tablas y relaciones necesarias.

En una base que ya tiene aplicada esa migración, detén el API y ejecuta una sola vez `node --env-file=.env migrations/2026-11-29-teacher-levels.js`. La migración clasifica los 18 docentes actuales como Primaria, crea 18 perfiles de Secundaria para los mismos cursos, transfiere a esos perfiles las ofertas e historiales de secundaria y completa los campos faltantes de los 26 registros Selenium identificados. Conserva los totales de matrículas, notas, asistencias y promedios, no elimina registros y aborta si la base no coincide con los datos esperados. Después, configura `PERSONAL_DEFAULT_PASSWORD` en `.env` y ejecuta una sola vez `node --env-file=.env migrations/2026-11-29-secondary-teacher-accounts.js` para completar sus datos ficticios y crear las cuentas con cambio de contraseña obligatorio.

Las altas nuevas de alumnos y personal generan una contraseña temporal aleatoria, que se muestra una sola vez al registrador y debe entregarse al usuario; se exige cambiarla en el primer inicio de sesión. El valor `PERSONAL_DEFAULT_PASSWORD` sigue siendo requerido solo por la migración de cuentas históricas de docentes descrita arriba. Los periodos académicos nuevos requieren una fecha de inicio, que sirve como referencia para validar la edad al matricular; la fecha de fin es opcional. Los correos de alumnos y docentes se forman con el nombre completo normalizado, separando nombres y apellidos con puntos, seguido del dominio correspondiente: `@academiadecam.edu.pe` para alumnos y `@acadecam.edu.pe` para docentes. Las cuatro cuentas de acceso demo originales conservan sus correos de prueba.

## Pruebas de carga con JMeter

El plan `jmeter/tc10-load-test.jmx` verifica la pagina principal, el estado de salud, el inicio de sesion y una consulta autenticada de matrículas con el rol jefe, que es el autorizado por la API. El workflow de GitHub Actions crea una instancia desechable de MySQL 8, carga el esquema y ejecuta una carga acotada por defecto (5 usuarios, ramp-up de 5 segundos y 2 iteraciones); al iniciarlo manualmente se pueden cambiar esos valores dentro de los limites del formulario. El reporte HTML, los resultados JTL y los logs se descargan desde **Actions > ejecucion > Artifacts > reporte-jmeter**.

Para ejecutar el plan localmente, configura y carga MySQL con el esquema de pruebas, inicia la aplicacion en el puerto 3001 (`$env:API_PORT = "3001"; node backend/servidor.js`) y ejecuta desde la raiz con JMeter instalado:

```powershell
$run = Get-Date -Format yyyyMMdd-HHmmss
New-Item -ItemType Directory -Force "jmeter\results\$run"
jmeter.bat -n -t jmeter\tc10-load-test.jmx -Jhost=127.0.0.1 -Jport=3001 -Jthreads=5 -JrampUp=5 -Jloops=2 -l "jmeter\results\$run\results.jtl" -e -o "jmeter\results\$run\html"
```

Los valores `threads`, `rampUp` y `loops` tambien se pueden cambiar en la linea de comandos; el plan permite parametrizar host, puerto, rol y credenciales de demostracion mediante propiedades `-J`. Las credenciales predeterminadas del plan corresponden a `jefe@acadecam.edu.pe`, porque un registrador recibira correctamente HTTP 403 al consultar matrículas.

## Reportes de pruebas en Kiwi TCMS

El workflow `.github/workflows/kiwi-tcms.yml` importa a Kiwi TCMS el reporte JUnit que produce el workflow Selenium, sin volver a ejecutar las pruebas. Se ejecuta al terminar Selenium para un push a `main`; los pull requests no se importan porque su artefacto no debe procesarse con credenciales privilegiadas. Configura la variable `KIWI_TCMS_URL` (endpoint HTTPS terminado en `/xml-rpc/`) y los secrets `KIWI_TCMS_USERNAME` y `KIWI_TCMS_PASSWORD` en GitHub. Si faltan credenciales o el reporte, el workflow lo indica y omite la importacion; el reporte Selenium sigue descargable como artefacto.

El registro de alumnos valida nombres, apellidos y DNI de 8 digitos en el navegador y en la API. El correo se genera con el nombre completo normalizado y el dominio `academiadecam.edu.pe`; no se acepta un correo manual enviado por el cliente. La tabla `alumno` aplica restricciones unicas al DNI y al correo, y la API convierte duplicados en respuestas HTTP 409. El almacenamiento local conserva una copia por cuenta para mostrar datos ya cargados, pero no reemplaza MySQL: sin conexión, los registros nuevos no se guardan y la consulta de datos puede estar desactualizada.

En el módulo de registro, el jefe académico puede crear alumnos, profesores y registradores; el registrador puede crear alumnos y profesores, pero no otros registradores. Para registrar profesores, el registrador consulta cursos y periodos en modo de solo lectura.

Al registrar personal, la API genera el correo institucional con el nombre completo normalizado y el dominio `acadecam.edu.pe` (por ejemplo, `ana.perez@acadecam.edu.pe`). Si el correo ya aparece en las cuentas o registros existentes, rechaza el alta con HTTP 409.

Para guardar un reporte JUnit junto con las capturas, ejecuta:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --junitxml=capturas_evidencia\reporte_selenium.xml
```

El esquema de `sistema_academico.sql` incluye sexo, procedencia y direccion para los alumnos, y una tabla `apoderado` relacionada con cada alumno. Los contactos demo usan el dominio reservado `example.invalid`. El script reinicia las tablas y los datos de prueba en cada ejecucion.
