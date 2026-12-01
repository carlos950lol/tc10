# Sustentación técnica del proyecto TC10

## 1. Propósito y alcance

Este documento describe la arquitectura, los flujos principales, el modelo de datos, la API, las pruebas y los archivos mantenidos del Sistema Académico TC10. Está pensado como material de consulta y sustentación: distingue las funciones conectadas a MySQL de las pantallas que todavía son demostrativas o están incompletas.

El proyecto es una aplicación web académica local para cuatro roles: jefe académico, registrador, docente y alumno. Combina una interfaz HTML/CSS/JavaScript, una API HTTP en Node.js, MySQL 8 y pruebas automáticas en Node.js, Pytest/Selenium, Axe y JMeter.

Las credenciales de demostración se mantienen en la sección inicial de [README.md](./README.md); no se duplican aquí. Son credenciales públicas de prueba y no deben utilizarse en un despliegue real.

## 2. Arquitectura general

```text
Navegador
  ├─ HTML inicial: frontend/views/dashboard.html
  ├─ HTML de pantallas y modales: frontend/views/
  ├─ CSS, imágenes y JavaScript: frontend/public/
  └─ fetch() con cookie de sesión
          │
          ▼
API HTTP Node.js: backend/servidor.js
  ├─ autenticación, sesiones y autorización por rol
  ├─ entrega de archivos estáticos y fragmentos HTML
  ├─ validaciones y operaciones académicas
  └─ consultas de dashboard
          │
          ▼
MySQL 8: sistema_academico
  ├─ esquema y datos de demostración: sistema_academico.sql
  └─ tablas relacionales, restricciones y transacciones

Verificación automatizada
  ├─ Node.js test runner: pruebas unitarias del backend
  ├─ Pytest + Selenium + Chrome/Edge: flujos del navegador
  ├─ Axe: accesibilidad de la pantalla de acceso
  ├─ JMeter: carga acotada de una secuencia HTTP básica
  └─ GitHub Actions: ejecución y publicación de evidencias
```

### Decisiones y límites de la arquitectura

- El servidor usa los módulos HTTP, `path`, `zlib` y `crypto` de Node.js; no depende de Express.
- `mysql2/promise` proporciona el pool y las consultas asíncronas a MySQL.
- La pantalla inicial entrega el acceso. Después del inicio de sesión se descargan las pantallas, los modales, los estilos generales y los módulos académicos.
- La API es la autoridad para validar sesión, rol y acceso a los datos. Ocultar un botón en la interfaz no sustituye los controles del servidor.
- `localStorage` conserva una copia por cuenta para mostrar datos previamente cargados; no reemplaza a MySQL ni garantiza que los cambios nuevos se guarden sin conexión.
- Las sesiones se mantienen en memoria del proceso del servidor y tienen una duración de ocho horas. Reiniciar el proceso elimina esas sesiones.
- El proyecto está preparado para demostración y pruebas locales. El SQL de instalación reinicia las tablas y los datos de la base `sistema_academico`; no es un procedimiento de despliegue productivo.

## 3. Roles y permisos

| Rol | Identificador API | Funciones principales |
|---|---|---|
| Jefe académico | `jefe` | Gestiona alumnos y personal, consulta matrículas, crea cursos y periodos, asigna docentes y administra matrículas. |
| Registrador | `registrador` | Registra alumnos y docentes; consulta cursos y periodos para apoyar el registro. No administra matrículas ni crea otros registradores. |
| Docente | `teacher` | Consulta sus asignaciones y alumnos asociados; gestiona asistencia, calificaciones, tareas y entregas de sus secciones; atiende reclamos relacionados. |
| Alumno | `student` | Consulta sus datos académicos, calificaciones, asistencia y tareas; registra entregas y puede realizar autoservicio de matrícula dentro de sus opciones permitidas. |

Las rutas de API comprueban estos permisos en el servidor. Las consultas de dashboard reducen además el conjunto de alumnos, notas, asistencias, matrículas, tareas y reclamos a los datos correspondientes al rol y, para el docente, a sus asignaciones.

## 4. Flujos funcionales implementados

### 4.1 Acceso, sesión y cambio de contraseña

1. El usuario elige su rol e ingresa correo y contraseña desde la pantalla de acceso.
2. `POST /api/login` valida las credenciales en la base de datos y crea una sesión asociada a una cookie.
3. La aplicación carga el portal, determina el menú del rol y recupera los datos de `/api/dashboard`.
4. `POST /api/logout` cierra la sesión. Las pruebas también eliminan cookies y almacenamiento local al terminar.
5. Las cuentas marcadas para cambio obligatorio pueden cambiar la contraseña mediante `POST /api/cambiar-contrasena`.

El servidor usa `scrypt` para proteger contraseñas y contempla la conversión de contraseñas heredadas al formato hash. Las cuentas demo iniciales y las cuentas nuevas tienen políticas distintas; la guía de ejecución y las credenciales están en [README.md](./README.md).

### 4.2 Registro de alumnos y personal

- El formulario de alumnos valida nombres, apellidos, DNI de ocho dígitos, fecha de nacimiento, ubicación académica y datos requeridos del apoderado.
- La validación también se realiza en el backend. El DNI y los correos únicos se refuerzan con restricciones de base de datos; los duplicados se devuelven como conflicto HTTP `409`.
- El correo institucional del alumno se previsualiza a partir del nombre y se genera en el servidor. El cliente no decide el correo final.
- El alta del alumno crea en una operación transaccional los registros relacionados que necesita el sistema, incluida la cuenta de acceso y el apoderado.
- El jefe académico puede crear alumnos, docentes y registradores. El registrador puede crear alumnos y docentes, pero no registradores.
- El alta de docentes incluye nivel, curso y periodo. Las asignaciones conectan docente, curso, nivel, grado, sección y periodo.
- Las altas nuevas producen una contraseña temporal que la interfaz muestra una sola vez. El usuario debe cambiarla al iniciar sesión.

### 4.3 Asignación docente, periodos y matrícula

La ubicación académica se representa por nivel, grado y sección: Primaria tiene grados 1–6, Secundaria 1–5, y ambos niveles usan secciones A, B y C. El periodo tiene el formato `AAAA-I` o `AAAA-II`.

1. El jefe académico crea o selecciona cursos y periodos.
2. El sistema administra ofertas docentes mediante `asignacion_docente`. Una oferta identifica el docente, curso, ubicación y periodo.
3. En la matrícula administrativa, el usuario selecciona alumno, ubicación, periodo y cursos/docentes disponibles. La interfaz prepara un resumen antes de confirmar.
4. El backend valida que cada curso y docente correspondan a la sección y periodo; la operación de varios cursos se ejecuta en una transacción para evitar una matrícula parcial.
5. La base impide duplicar la matrícula del mismo alumno, curso y periodo. Una matrícula retirada puede reactivarse según las reglas del servicio.
6. La fecha de inicio del periodo se usa para comprobar la edad respecto al nivel y grado.
7. El alumno puede consultar sus opciones y matricularse mediante autoservicio. La identidad y ubicación se obtienen de la sesión, no de valores confiados al navegador.

El identificador `idAsignacion` mantiene el vínculo concreto entre matrícula y oferta docente; es el criterio de aislamiento que también delimita listas de asistencia, calificaciones y tareas.

### 4.4 Tareas y evaluaciones

- El docente publica tareas para una asignación concreta, con título, descripción, tipo y fecha límite.
- El alumno solo consulta tareas de sus matrículas activas y puede registrar su entrega mediante un botón.
- La entrega guarda alumno, tarea y fecha/hora real en `entrega_tarea`. Esta versión no adjunta archivos.
- El estado mostrado al alumno se calcula en función de la fecha límite y de la entrega: **pendiente** mientras no venza, **atrasada** después de vencer sin entrega, y **entregada** o **atrasada** según si la entrega ocurrió dentro del plazo o después.
- El docente puede abrir el detalle de una tarea, filtrar asignaciones por nivel/grado/sección y revisar quién entregó, quién está pendiente y quién entregó tarde.
- El flujo de tareas/evaluaciones y filtros por sección se comprueba en el TC026 de Selenium.

Las calificaciones se consultan por asignación. El docente puede registrar y modificar notas con valores entre 0 y 20; el backend conserva las notas y recalcula promedios. El alumno consulta únicamente sus propias notas.

### 4.5 Asistencia

El docente selecciona una asignación y fecha, carga la lista de alumnos de esa sección, registra presentes/tardanzas/ausentes y consulta el historial. El servidor valida que la asignación pertenezca al docente autenticado. El alumno ve sus datos de asistencia; el calendario de la interfaz presenta su historial.

### 4.6 Reclamos

El alumno puede crear un reclamo con motivo, tipo, prioridad y descripción. Los docentes autorizados y el jefe académico pueden avanzar el reclamo entre pendiente, en revisión y resuelto. Las consultas respetan el alcance del rol.

## 5. API HTTP

Todas las rutas bajo `/api/`, salvo salud, inicio y cierre de sesión, requieren sesión. La tabla resume las rutas implementadas en [backend/servidor.js](./backend/servidor.js).

| Ruta | Acceso y propósito |
|---|---|
| `GET /api/salud` | Pública. Informa si la API responde y si hay conexión MySQL. La usan las pruebas para decidir si la base está disponible. |
| `POST /api/login` | Pública. Valida credenciales, rol/cuenta y crea sesión. |
| `POST /api/logout` | Elimina la cookie de sesión y cierra la sesión activa. |
| `POST /api/cambiar-contrasena` | Usuario autenticado. Cambia la contraseña y resuelve el cambio obligatorio. |
| `GET /api/dashboard` | Cualquier usuario autenticado; devuelve datos filtrados por rol y asignaciones. |
| `POST /api/alumno` | Jefe académico o registrador; registra alumno y datos relacionados. |
| `POST /api/personal` | Jefe; registra personal permitido. Registrador; solo puede crear docentes. |
| `GET /api/curso` | Jefe, docente o registrador; puede filtrar ofertas académicas. |
| `POST /api/curso`, `PUT /api/curso/:nrc` | Solo jefe; administra el catálogo de cursos. |
| `GET /api/docente` | Solo jefe; lista docentes para gestión académica. |
| `GET /api/anio-academico` | Jefe, docente o registrador; consulta periodos. |
| `POST /api/anio-academico`, `PUT /api/anio-academico/:periodo` | Solo jefe; crea periodos o actualiza sus fechas. |
| `GET /api/asignacion-docente` | Jefe o docente; devuelve asignaciones dentro del alcance autorizado. |
| `POST /api/asignacion-docente` | Solo jefe; crea asignaciones docentes. |
| `GET /api/asistencia/alumnos` | Solo docente; obtiene alumnos de la asignación seleccionada. |
| `GET /api/asistencia`, `POST /api/asistencia` | Solo docente; consulta historial o registra asistencia propia. |
| `GET /api/calificacion` | Docente consulta por asignación; alumno consulta sus propias calificaciones. |
| `POST /api/calificacion` | Solo docente; registra notas de una asignación propia. |
| `GET /api/matricula` | Solo jefe; consulta matrículas administrativas. |
| `GET /api/matricula/opciones` | Solo alumno; consulta periodos, cursos y ofertas disponibles para sí mismo. |
| `POST /api/matricula` | Jefe registra matrícula administrativa; alumno realiza autoservicio. |
| `PUT /api/matricula/:id` | Solo jefe; actualiza el estado de una matrícula. |
| `POST /api/tarea` | Solo docente; publica tarea en una asignación propia. |
| `GET /api/tarea/:id/entregas` | Solo docente autorizado; consulta el estado de entregas. |
| `POST /api/tarea/:id/entrega` | Solo alumno asignado; registra la entrega propia. |
| `POST /api/reclamo` | Solo alumno; registra un reclamo propio. |
| `PUT /api/reclamo/:id` | Jefe o docente con acceso al reclamo; avanza su estado. |

El servidor también sirve el HTML inicial, los fragmentos del portal, CSS, JavaScript, imágenes y `robots.txt`. Las respuestas de archivos compresibles pueden usar Brotli o gzip cuando el cliente lo permite.

## 6. Modelo de datos MySQL

El esquema de [sistema_academico.sql](./sistema_academico.sql) crea 17 tablas. Las claves, restricciones únicas, comprobaciones de rango e índices reducen inconsistencias; varias operaciones de negocio usan transacciones.

| Tabla | Propósito |
|---|---|
| `alumno` | Identidad, DNI, contacto y ubicación académica del estudiante. |
| `apoderado` | Contacto del apoderado; la relación es de un apoderado asociado por alumno en el esquema actual. |
| `docente` | Perfil del docente y curso asociado. |
| `curso` | Catálogo de cursos identificado por NRC. |
| `anio_academico` | Periodos, estado y fechas de inicio/fin. |
| `asignacion_docente` | Oferta de un docente y curso para nivel, grado, sección y periodo. |
| `matricula` | Matrícula de un alumno a curso/oferta en periodo y sección determinados. |
| `calificacion` | Notas por alumno, curso, evaluación, docente y periodo. |
| `promedio` | Promedio agregado por alumno, curso, docente y periodo. |
| `asistencia` | Registro de presencia por alumno, curso y fecha, con docente y periodo. |
| `tarea` | Actividad asignada a un curso/oferta, fechas, tipo y descripción. |
| `entrega_tarea` | Registro individual de entrega, con clave compuesta tarea/alumno y fecha real. |
| `reclamo` | Solicitud académica o administrativa presentada por alumno. |
| `respuesta_reclamo` | Respuesta y responsable de atención del reclamo. |
| `usuario` | Credenciales, rol y vínculo opcional a alumno o docente. |
| `pago` | Estructura de datos para pagos del alumno. |
| `constancia` | Estructura de datos para solicitudes de constancias. |

No hay una tabla independiente `seccion` creada en el esquema actual; la sección se guarda como atributo en alumno, matrícula y asignación docente. Los nombres `seccion` que aparecen en la limpieza inicial del SQL no constituyen una tabla funcional del modelo actual.

### Relaciones e integridad destacadas

- Alumno → apoderado, matrícula, calificación, asistencia, reclamo, pago y constancia mediante claves foráneas.
- Usuario → alumno o docente mediante claves foráneas opcionales.
- Docente ↔ curso mediante el curso del docente y sus asignaciones.
- Asignación docente → docente, curso y periodo; su combinación de docente/curso/ubicación/periodo es única.
- Matrícula → alumno, curso, periodo y asignación docente; un alumno no puede tener dos matrículas del mismo curso en el mismo periodo.
- Tarea → curso y asignación; entrega → tarea y alumno. La clave primaria de entrega evita duplicar la entrega del mismo alumno para una misma tarea.
- Calificaciones y promedios tienen validaciones para mantener notas en el rango esperado.

### Esquema demo y migraciones

El SQL principal carga datos ficticios reproducibles para pruebas y demostración, incluidos alumnos, docentes, cuentas, cursos, asignaciones, matrículas y registros académicos. Ejecutarlo vuelve a crear las tablas y borra los datos existentes de `sistema_academico`.

Para una base ya existente se proporcionan migraciones incrementales. Deben revisarse contra el estado real de la base y ejecutarse una sola vez, en el orden indicado en [README.md](./README.md). Algunas migraciones comprueban IDs y cantidades esperadas, se protegen con transacciones o abortan si detectan datos incompatibles.

## 7. Pruebas y evidencia

### 7.1 Pruebas automatizadas

La configuración de [pytest.ini](./pytest.ini) recoge pruebas Selenium bajo `tc10_pruebas` y define los marcadores `local`, `mysql` y `mysql_optional`. La suite actual contiene 26 casos funcionales TC y la auditoría Axe: 27 pruebas recogidas en total.

| Caso | Comprobación principal |
|---|---|
| TC001 | Inicio de sesión válido y apertura del módulo de matrícula. |
| TC002 | Búsqueda de código de alumno inexistente y mensaje vacío. |
| TC003 | Rechazo de registro sin apellidos, en interfaz y API. |
| TC004 | Rechazo de DNI alfanumérico o con formato inválido. |
| TC005 | Rechazo de DNI duplicado sin crear otro alumno. |
| TC006 | Consulta de matrículas por el jefe académico. |
| TC007 | El registrador no accede a la administración de matrículas. |
| TC008 | El alumno no accede a la consulta administrativa de matrículas. |
| TC009 | Resumen de matrícula refleja curso y turno. |
| TC010 | Matrícula incompleta muestra validación y no se confirma. |
| TC011 | Doble confirmación no crea matrículas duplicadas. |
| TC012 | Error controlado de API no deja un registro parcial. |
| TC013 | Registro de alumno persiste después de actualizar la página. |
| TC014 | Filtro de matrículas sin resultados presenta estado vacío. |
| TC015 | Consulta coincide con alumno, curso, docente y sección de la matrícula. |
| TC016 | Nombres con tildes y ñ se conservan. |
| TC017 | API protegida rechaza una consulta sin sesión. |
| TC018 | Flujo completo de selección y confirmación de matrícula. |
| TC019 | Permisos del registrador para crear alumnos y docentes y rechazo de datos inválidos. |
| TC020 | El alumno accede al autoservicio, no a la administración ni al registro. |
| TC021 | DNI duplicado en registro se rechaza sin duplicar datos. |
| TC022 | Matrícula persiste después de actualizar y volver a iniciar sesión. |
| TC023 | Registro sin nombres se rechaza. |
| TC024 | El jefe puede elegir alumno, docente o registrador y se rechazan datos incompletos. |
| TC025 | El correo institucional del alumno se previsualiza automáticamente. |
| TC026 | Tareas y evaluaciones: estados de entrega, filtros de grado/sección y detalle docente. |
| Axe | Auditoría WCAG 2.0/2.1 A/AA de la pantalla de acceso. |

Los casos `mysql` requieren la base y los datos demo. `local` indica que el caso no está comprobando persistencia, pero los flujos autenticados todavía requieren cuentas disponibles en MySQL. `mysql_optional` identifica comprobaciones que pueden ejecutarse sin la base. Pytest registra capturas y diagnósticos; las carpetas de evidencia se excluyen del control de versiones.

Las pruebas unitarias de Node.js se ejecutan con `npm test`. Cubren reglas de validación, operaciones transaccionales y estados de entrega. Entre los casos específicos están rollback de matrícula ante un error intermedio, uso de identidad de sesión en autoservicio, integridad de asignaciones y límites de fecha/estado.

### 7.2 JMeter, Lighthouse y SonarCloud

- [jmeter/tc10-load-test.jmx](./jmeter/tc10-load-test.jmx) verifica la página principal, el estado de salud, el login y una consulta autenticada de matrículas con rol jefe. El workflow usa por defecto 5 usuarios virtuales, ramp-up de 5 segundos y 2 iteraciones; valida las muestras y guarda JTL, HTML y logs.
- Lighthouse audita localmente la pantalla inicial servida en `http://127.0.0.1:3001/`. Es una ejecución separada de las pruebas Selenium.
- [sonar-project.properties](./sonar-project.properties) identifica el proyecto y organización de SonarCloud. No existe un workflow Sonar dedicado entre los workflows versionados aquí; que el análisis se ejecute depende de la integración configurada fuera de estos archivos.

### 7.3 Ejecución local

Consultar [README.md](./README.md) para instalación, variables de entorno, credenciales demo, carga del esquema, selección de navegador y generación de evidencia. Los comandos esenciales son:

```powershell
npm install
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm start
.\.venv\Scripts\python.exe -m pytest -q
npm test
```

La aplicación se abre en `http://localhost:3001`. La configuración de MySQL se copia desde [.env.example](./.env.example) a `.env`; el archivo real `.env` no se versiona.

## 8. Automatización CI/CD

| Workflow | Cuándo se ejecuta | Qué valida o publica |
|---|---|---|
| [selenium.yml](./.github/workflows/selenium.yml) | Push, pull request a `main` o ejecución manual. | Prepara Node/Python/Chrome y MySQL 8 desechable; instala dependencias, ejecuta `npm test`, importa el SQL, comprueba salud/MySQL, ejecuta Selenium y publica reportes y evidencias. |
| [jmeter.yml](./.github/workflows/jmeter.yml) | Push, pull request a `main` o ejecución manual parametrizada. | Inicia MySQL, servidor y JMeter 5.6.3; verifica checksum del paquete, limita los parámetros de carga, valida todas las muestras y publica reportes/logs. |
| [lighthouse.yml](./.github/workflows/lighthouse.yml) | Push o pull request a `main`. | Inicia el servidor local y audita la página de acceso; el action publica los artefactos de Lighthouse. |
| [kiwi-tcms.yml](./.github/workflows/kiwi-tcms.yml) | Al finalizar Selenium en `main`. | Descarga el JUnit ya generado y lo importa a Kiwi TCMS si están configurados el endpoint y los secretos; si falta el reporte o la configuración, lo notifica y omite la importación. |

Los resultados JUnit y las evidencias del navegador están en el artefacto `evidencias-selenium`; los de carga están en `reporte-jmeter`. Kiwi TCMS consume el resultado Selenium y no ejecuta nuevamente los casos.

## 9. Límites conocidos que conviene explicar en la sustentación

1. **Datos de prueba, no producción:** el SQL principal contiene `DROP TABLE` y reconstruye el esquema; solo se debe ejecutar en una base desechable o respaldada.
2. **Mensajería:** la pantalla informa que el módulo no está disponible. El modal de redacción no equivale a un flujo persistente de mensajes.
3. **Avisos y eventos:** existen pantallas y modales de interfaz, pero no hay una API de avisos/eventos conectada en el servidor.
4. **Horario:** hay una pantalla/modal, pero no hay rutas de API ni almacenamiento de horarios implementados en este backend.
5. **Pagos y constancias:** hay tablas en MySQL, pero no se encontraron pantallas ni rutas API para operar esos procesos.
6. **Adjuntos de tareas:** la entrega registra fecha y alumno; no se suben archivos.
7. **Perfil y sección:** los botones Guardar de esos modales llaman a `saveProfile()` y `saveSeccionEdit()`, funciones que no están implementadas en los JavaScript versionados; tampoco existen rutas API para esas operaciones. La función de cambio de contraseña sí tiene su propia ruta.
8. **Guion de Windows:** [ejecutar pruebas.bat](./ejecutar%20pruebas.bat) muestra un mensaje que dice “20 casos”; Pytest descubre 27 pruebas actualmente. El mensaje es texto informativo desactualizado y no limita lo que Pytest recoge.
9. **Credenciales demo:** son exclusivamente para pruebas locales. Las cuentas nuevas tienen contraseña temporal distinta y cambio obligatorio.

Estos límites no impiden demostrar los flujos conectados descritos anteriormente, pero deben diferenciarse de módulos cuyo HTML o estructura de base de datos aún no está respaldado por lógica completa.

## 10. Inventario archivo por archivo

El inventario corresponde a los **86 archivos rastreados** del repositorio en el momento de preparar esta guía. Los archivos ignorados de `.env`, `.venv`, `node_modules`, cachés y reportes generados no forman parte del inventario versionado.

### 10.1 Raíz del repositorio — 10 archivos

| Archivo | Función |
|---|---|
| [.env.example](./.env.example) | Plantilla de conexión MySQL, puerto de API y configuración para la migración de cuentas históricas. |
| [.gitignore](./.gitignore) | Excluye secretos locales, dependencias, cachés y resultados de pruebas/carga. |
| [README.md](./README.md) | Guía operativa: credenciales demo, requisitos, ejecución, pruebas, migraciones y JMeter. |
| [ejecutar pruebas.bat](./ejecutar%20pruebas.bat) | Lanzador de Pytest para Windows; su texto de cantidad de casos requiere actualizarse. |
| [package.json](./package.json) | Metadatos, scripts `start`/`test` y dependencias Node.js (`mysql2`, `axe-core`). |
| [package-lock.json](./package-lock.json) | Árbol exacto de dependencias para instalaciones reproducibles con `npm ci`. |
| [pytest.ini](./pytest.ini) | Descubrimiento de pruebas Selenium y marcadores de requisitos MySQL. |
| [requirements.txt](./requirements.txt) | Dependencias Python de Selenium y Pytest. |
| [sistema_academico.sql](./sistema_academico.sql) | Crea y carga el esquema y los datos demo; reinicia las tablas existentes. |
| [sonar-project.properties](./sonar-project.properties) | Clave de proyecto y organización de SonarCloud. |

### 10.2 GitHub Actions — 4 archivos

| Archivo | Función |
|---|---|
| [.github/workflows/selenium.yml](./.github/workflows/selenium.yml) | Pipeline de pruebas unitarias y de navegador con MySQL/Chrome y artefactos. |
| [.github/workflows/jmeter.yml](./.github/workflows/jmeter.yml) | Pipeline de carga JMeter con límites, aserciones y reportes. |
| [.github/workflows/lighthouse.yml](./.github/workflows/lighthouse.yml) | Auditoría Lighthouse de la aplicación local. |
| [.github/workflows/kiwi-tcms.yml](./.github/workflows/kiwi-tcms.yml) | Importa a Kiwi TCMS el JUnit del workflow Selenium completado. |

### 10.3 Backend — 13 archivos

| Archivo | Función |
|---|---|
| [backend/servidor.js](./backend/servidor.js) | Servidor HTTP, recursos estáticos, compresión, autenticación, cookie/sesiones y rutas API/autorización. |
| [backend/consultas.js](./backend/consultas.js) | Pool MySQL y consultas del dashboard; aplica el filtro de datos por rol y calcula indicadores. |
| [backend/servicios/academicos.js](./backend/servicios/academicos.js) | Servicios de asignaciones, listas, asistencia, notas y matrícula transaccional. |
| [backend/servicios/academicos.test.js](./backend/servicios/academicos.test.js) | Pruebas de validación, límites por sección, transacciones y autoservicio de matrícula. |
| [backend/servicios/alumnos.js](./backend/servicios/alumnos.js) | Alta transaccional de alumno y datos relacionados, cuenta y ofertas necesarias. |
| [backend/servicios/alumnos.test.js](./backend/servicios/alumnos.test.js) | Prueba del comportamiento de generación de ofertas académicas para alumno. |
| [backend/servicios/tareas.js](./backend/servicios/tareas.js) | Normaliza fechas y calcula estado entregada/atrasada/pendiente. |
| [backend/servicios/tareas.test.js](./backend/servicios/tareas.test.js) | Casos límite de fechas límite, entrega posterior y fechas inválidas. |
| [backend/validaciones/alumno.js](./backend/validaciones/alumno.js) | Reglas de validez de datos personales, DNI, ubicación y edad del alumno. |
| [backend/validaciones/alumno.test.js](./backend/validaciones/alumno.test.js) | Pruebas de las reglas de validación de alumnos. |
| [backend/validaciones/correo.js](./backend/validaciones/correo.js) | Funciones de normalización y validación de correo institucional. |
| [backend/validaciones/personal.js](./backend/validaciones/personal.js) | Validaciones de personal y generación/normalización de correo institucional. |
| [backend/validaciones/personal.test.js](./backend/validaciones/personal.test.js) | Pruebas de validación y generación de correo de personal. |

### 10.4 Frontend — 43 archivos

#### JavaScript — 7 archivos

| Archivo | Función |
|---|---|
| [frontend/public/js/app/autenticacion.js](./frontend/public/js/app/autenticacion.js) | Selección de rol, carga diferida de fragmentos/estilos/scripts y envío de login. |
| [frontend/public/js/app/aplicacion.js](./frontend/public/js/app/aplicacion.js) | Inicio del portal, menús por rol, dashboard, asistencia, tareas, perfil, navegación y modales. |
| [frontend/public/js/features/gestion-academica/gestion-academica.js](./frontend/public/js/features/gestion-academica/gestion-academica.js) | Interacción de matrículas, registro, configuración académica, reclamos y listas. |
| [frontend/public/js/screens/calificaciones/calificaciones.js](./frontend/public/js/screens/calificaciones/calificaciones.js) | Renderizado/filtros, promedio, edición y exportación CSV; integra lectura/guardado de notas docentes por API. |
| [frontend/public/js/shared/configuracion.js](./frontend/public/js/shared/configuracion.js) | Configuración global de API, niveles, grados, secciones y formateo de ubicación. |
| [frontend/public/js/shared/estado-datos.js](./frontend/public/js/shared/estado-datos.js) | Estado compartido, caché por usuario, carga del dashboard y funciones cliente para altas/API. |
| [frontend/public/js/shared/validaciones-registro.js](./frontend/public/js/shared/validaciones-registro.js) | Validación de formulario de alumno en el navegador. |

#### CSS, imágenes, recursos y shell HTML — 11 archivos

| Archivo | Función |
|---|---|
| [frontend/public/css/estilos.css](./frontend/public/css/estilos.css) | Estilos generales del portal y componentes visuales. |
| [frontend/public/robots.txt](./frontend/public/robots.txt) | Reglas para crawlers; permite el sitio y excluye `/api/`. |
| [frontend/public/images/academia-favicon-v1.png](./frontend/public/images/academia-favicon-v1.png) | Icono de pestaña del sitio. |
| [frontend/public/images/academia-logo-v1.jpg](./frontend/public/images/academia-logo-v1.jpg) | Variante anterior del logotipo; no está referenciada por el HTML actual. |
| [frontend/public/images/academia-logo-v2.jpg](./frontend/public/images/academia-logo-v2.jpg) | Logotipo utilizado en la cabecera/sidebar del portal. |
| [frontend/public/images/login-campus-v1.jpg](./frontend/public/images/login-campus-v1.jpg) | Imagen alternativa/anterior de acceso. |
| [frontend/public/images/login-campus-v2.jpg](./frontend/public/images/login-campus-v2.jpg) | Imagen alternativa/anterior de acceso. |
| [frontend/public/images/login-campus-v3.jpg](./frontend/public/images/login-campus-v3.jpg) | Imagen de campus que usa la pantalla actual de acceso. |
| [frontend/public/images/login-classroom-v1.jpg](./frontend/public/images/login-classroom-v1.jpg) | Imagen alternativa de aula; no está referenciada actualmente. |
| [frontend/public/images/login-classroom-v2.jpg](./frontend/public/images/login-classroom-v2.jpg) | Otra variante de imagen de aula; no está referenciada actualmente. |
| [frontend/views/dashboard.html](./frontend/views/dashboard.html) | Documento HTML inicial, pantalla de acceso y contenedor del portal. |

#### Fragmentos de pantalla — 13 archivos

| Archivo | Función |
|---|---|
| [frontend/views/screens/dashboard.html](./frontend/views/screens/dashboard.html) | Contenido del dashboard y áreas de indicadores dinámicos. |
| [frontend/views/screens/alumnos.html](./frontend/views/screens/alumnos.html) | Directorio de alumnos y área de seguimiento. |
| [frontend/views/screens/asistencia.html](./frontend/views/screens/asistencia.html) | Registro e historial de asistencia y calendario del alumno. |
| [frontend/views/screens/avisos.html](./frontend/views/screens/avisos.html) | Maquetación de comunicados, eventos y directorio institucional. |
| [frontend/views/screens/calificaciones.html](./frontend/views/screens/calificaciones.html) | Tabla de calificaciones, selección de asignación, filtros y acciones docentes. |
| [frontend/views/screens/horario.html](./frontend/views/screens/horario.html) | Maquetación del horario académico. |
| [frontend/views/screens/matricula.html](./frontend/views/screens/matricula.html) | Matrícula administrativa y autoservicio separado para alumno. |
| [frontend/views/screens/mensajes.html](./frontend/views/screens/mensajes.html) | Pantalla de mensajería que actualmente comunica que no está disponible. |
| [frontend/views/screens/perfil.html](./frontend/views/screens/perfil.html) | Datos de cuenta y formulario de cambio de contraseña. |
| [frontend/views/screens/reclamo.html](./frontend/views/screens/reclamo.html) | Formulario/listado de reclamos. |
| [frontend/views/screens/registro.html](./frontend/views/screens/registro.html) | Alta de alumnos/personal y gestión de cursos, periodos y asignaciones. |
| [frontend/views/screens/seccion.html](./frontend/views/screens/seccion.html) | Datos y lista de alumnos de la sección o asignaciones visibles. |
| [frontend/views/screens/tareas.html](./frontend/views/screens/tareas.html) | Lista y filtros de tareas/evaluaciones y acciones según rol. |

#### Fragmentos de modales — 12 archivos

| Archivo | Función |
|---|---|
| [frontend/views/modals/alumnos.html](./frontend/views/modals/alumnos.html) | Formulario modal de alta de alumno. |
| [frontend/views/modals/avisos.html](./frontend/views/modals/avisos.html) | Formulario de nuevo aviso; la pantalla no tiene API de persistencia conectada. |
| [frontend/views/modals/calificaciones.html](./frontend/views/modals/calificaciones.html) | Modales de edición y previsualización; el alta auxiliar añade datos solo a la caché local, mientras que la edición docente usa la API. |
| [frontend/views/modals/horario.html](./frontend/views/modals/horario.html) | Modal visual de edición de horario. |
| [frontend/views/modals/matricula.html](./frontend/views/modals/matricula.html) | Modal auxiliar/legacy de matrícula. El flujo principal conectado a MySQL usa el formulario del fragmento de matrícula. |
| [frontend/views/modals/mensajes.html](./frontend/views/modals/mensajes.html) | Modal de redacción de mensaje sin servicio de mensajería conectado. |
| [frontend/views/modals/perfil.html](./frontend/views/modals/perfil.html) | Formulario visual de edición de perfil. |
| [frontend/views/modals/reclamo.html](./frontend/views/modals/reclamo.html) | Formulario de creación de reclamo conectado al servicio académico. |
| [frontend/views/modals/registro.html](./frontend/views/modals/registro.html) | Formulario modal de registro. |
| [frontend/views/modals/seccion.html](./frontend/views/modals/seccion.html) | Formulario visual de edición de sección. |
| [frontend/views/modals/shared.html](./frontend/views/modals/shared.html) | Elementos compartidos, incluida confirmación de cierre de sesión. |
| [frontend/views/modals/tareas.html](./frontend/views/modals/tareas.html) | Formularios de nueva tarea y detalle de entregas por alumno. |

### 10.5 Pruebas de navegador — 10 archivos

| Archivo | Función |
|---|---|
| [tc10_pruebas/.gitignore](./tc10_pruebas/.gitignore) | Excluye evidencia y artefactos generados por las pruebas. |
| [tc10_pruebas/__init__.py](./tc10_pruebas/__init__.py) | Marca el paquete de pruebas Python. |
| [tc10_pruebas/conftest.py](./tc10_pruebas/conftest.py) | Fixtures de URL, disponibilidad MySQL, navegadores, limpieza de sesión y capturas/diagnósticos. |
| [tc10_pruebas/selenium_helpers.py](./tc10_pruebas/selenium_helpers.py) | Funciones compartidas para login y navegación a matrícula/registro. |
| [tc10_pruebas/screens/__init__.py](./tc10_pruebas/screens/__init__.py) | Paquete para pruebas de pantallas. |
| [tc10_pruebas/screens/registro_alumno/__init__.py](./tc10_pruebas/screens/registro_alumno/__init__.py) | Paquete de helpers de registro de alumno. |
| [tc10_pruebas/screens/registro_alumno/.gitkeep](./tc10_pruebas/screens/registro_alumno/.gitkeep) | Mantiene la carpeta destinada a evidencia de registro en Git. |
| [tc10_pruebas/screens/registro_alumno/helpers.py](./tc10_pruebas/screens/registro_alumno/helpers.py) | Datos y acciones Selenium reutilizables para registrar alumnos y comprobar errores/API. |
| [tc10_pruebas/screens/tc10/__init__.py](./tc10_pruebas/screens/tc10/__init__.py) | Paquete de suite TC10. |
| [tc10_pruebas/screens/tc10/demo_tc10_casos.py](./tc10_pruebas/screens/tc10/demo_tc10_casos.py) | Casos TC001–TC026 y auditoría Axe de acceso. |

### 10.6 Migraciones y rendimiento — 6 archivos

| Archivo | Función |
|---|---|
| [migrations/2026-11-29-teacher-enrollment-choice.sql](./migrations/2026-11-29-teacher-enrollment-choice.sql) | Añade la relación matrícula/oferta docente y genera ofertas compatibles sin reiniciar los datos. |
| [migrations/2026-11-29-teacher-levels.js](./migrations/2026-11-29-teacher-levels.js) | Clasifica docentes existentes, crea perfiles separados por nivel y migra asociaciones de secundaria con verificaciones transaccionales. |
| [migrations/2026-11-29-secondary-teacher-accounts.js](./migrations/2026-11-29-secondary-teacher-accounts.js) | Completa perfiles ficticios de secundaria y crea sus cuentas con contraseña hash y cambio obligatorio. |
| [migrations/2026-12-01-personal-and-claims.sql](./migrations/2026-12-01-personal-and-claims.sql) | Añade DNI/teléfono de personal, flexibiliza DNI de apoderado y agrega tipo de reclamo. |
| [migrations/2026-12-01-task-submissions.sql](./migrations/2026-12-01-task-submissions.sql) | Asocia tareas a ofertas y crea la tabla individual de entregas conservando tareas anteriores. |
| [jmeter/tc10-load-test.jmx](./jmeter/tc10-load-test.jmx) | Plan JMeter de cuatro solicitudes: página principal, salud, login y consulta autenticada de matrículas. |

## 11. Resumen para exposición

Una forma breve y fiel al código de presentar el proyecto:

> TC10 es un sistema académico web con cuatro perfiles. Una interfaz de carga diferida se comunica con una API Node.js que valida sesiones y permisos antes de consultar MySQL. Sus flujos centrales cubren registro de alumnos/personal, asignación docente, matrícula, asistencia, calificaciones, tareas con estados de entrega y reclamos. El proyecto incorpora restricciones relacionales y transacciones para proteger la integridad, pruebas unitarias y de navegador, auditoría Axe, carga JMeter y pipelines de GitHub Actions. Las pantallas de mensajería, avisos, horarios, pagos y constancias son áreas incompletas o estructurales y no deben presentarse como flujos persistentes terminados.
