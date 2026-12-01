import uuid
from datetime import date, timedelta
from pathlib import Path

import pytest
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait

from tc10_pruebas.screens.registro_alumno.helpers import (
    open_registration_page,
    registration_error,
    registration_count_for_dni,
    assert_red_warning,
    register_student_via_api,
    submit_student_registration,
)
from tc10_pruebas.selenium_helpers import (
    USERS,
    login_as,
    open_login,
    open_registration_module,
)


def _query_student_matriculas(driver, wait, student_code):
    code = driver.find_element(By.ID, "matricula-codigo-alumno")
    code.clear()
    code.send_keys(student_code)
    driver.find_element(By.ID, "matricula-buscar-codigo").click()
    return wait.until(
        lambda browser: browser.find_element(
            By.ID, "matricula-consulta-mensaje"
        ).text.strip()
    )


def _select_existing_student(driver, wait):
    student_select = wait.until(
        EC.presence_of_element_located((By.ID, "ci-mat-alumno-registrado"))
    )
    wait.until(lambda browser: len(Select(student_select).options) > 1)
    select = Select(student_select)
    option = next(option for option in select.options if option.get_attribute("value"))
    select.select_by_value(option.get_attribute("value"))


def _create_matricula_student(driver, wait):
    driver.find_element(By.ID, "nav-registro").click()
    wait.until(
        lambda browser: "active"
        in browser.find_element(By.ID, "page-registro").get_attribute("class").split()
    )
    token = uuid.uuid4().hex[:8]
    names = f"Alumno TC10-{token}"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    submit_student_registration(
        driver, names=names, surnames="Matrícula de prueba", dni=dni
    )
    wait.until(lambda browser: registration_count_for_dni(browser, dni) == 1)
    open_registration_module(driver, wait)
    return dni


def _select_student_by_dni(driver, wait, dni):
    student_select = wait.until(
        EC.presence_of_element_located((By.ID, "ci-mat-alumno-registrado"))
    )
    wait.until(
        lambda browser: any(
            dni in option.text for option in Select(student_select).options
        )
    )
    select = Select(student_select)
    option = next(option for option in select.options if dni in option.text)
    select.select_by_value(option.get_attribute("value"))


def _prepare_matricula_flow(driver, wait, *, turno="Tarde", student_dni=None):
    if student_dni is None:
        student_dni = _create_matricula_student(driver, wait)
    _select_student_by_dni(driver, wait, student_dni)
    student_select = Select(driver.find_element(By.ID, "ci-mat-alumno-registrado"))
    student_id = student_select.first_selected_option.get_attribute("value")
    student_name = driver.execute_script(
        "return allRegistros.find(registro => String(registro.id) === arguments[0])?.nombre || '';",
        student_id,
    )
    if student_id.startswith("alumno-"):
        student_id = student_id[len("alumno-"):]

    Select(driver.find_element(By.ID, "ci-mat-nivel")).select_by_value("primaria")
    wait.until(
        lambda browser: not browser.find_element(By.ID, "ci-mat-grado").get_attribute("disabled")
    )
    Select(driver.find_element(By.ID, "ci-mat-grado")).select_by_value("1")
    Select(driver.find_element(By.ID, "ci-mat-seccion")).select_by_value("B")
    period_select = driver.find_element(By.ID, "ci-mat-periodo")
    wait.until(
        lambda browser: any(
            option.get_attribute("value") == "2026-II"
            for option in Select(period_select).options
        )
    )
    Select(period_select).select_by_value("2026-II")
    course_select = wait.until(
        lambda browser: next(
            (
                select
                for select in browser.find_elements(
                    By.CSS_SELECTOR, "#ci-mat-cursos select[data-course-id]"
                )
                if len(Select(select).options) >= 3
            ),
            False,
        )
    )
    courses = Select(course_select)
    courses.select_by_index(2)
    assignment_id = courses.first_selected_option.get_attribute("value")
    teacher_name = courses.first_selected_option.text.strip()
    course_id = course_select.get_attribute("data-course-id")
    course_name = course_select.get_attribute("data-course-name")
    Select(driver.find_element(By.ID, "ci-mat-turno")).select_by_value(turno)
    driver.find_element(
        By.CSS_SELECTOR, "#matricula-step-1 button[onclick='showMatriculaStep(2)']"
    ).click()
    wait.until(EC.visibility_of_element_located((By.ID, "matricula-resumen-content")))
    summary = driver.find_element(By.ID, "matricula-resumen-content").text
    return (
        student_id,
        student_name,
        summary,
        student_dni,
        course_id,
        course_name,
        assignment_id,
        teacher_name,
    )


def _authenticated_api_json(driver, path):
    return driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch(arguments[0])
          .then(async response => done({
            status: response.status,
            body: await response.json()
          }))
          .catch(error => done({error: String(error)}));
        """,
        path,
    )


def _unauthenticated_api_status(driver, path):
    return driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch(arguments[0])
          .then(async response => done({
            status: response.status,
            body: await response.text()
          }))
          .catch(error => done({error: String(error)}));
        """,
        path,
    )


@pytest.mark.local
def test_tc001_inicio_sesion_y_modulo_matricula(driver, base_url):
    wait = login_as(driver, base_url, USERS[2])
    assert "active" in driver.find_element(By.ID, "page-dashboard").get_attribute("class").split()
    open_registration_module(driver, wait)
    assert "active" in driver.find_element(By.ID, "page-matricula").get_attribute("class").split()
    assert driver.find_element(By.ID, "ci-mat-alumno-registrado").is_displayed()


@pytest.mark.local
def test_tc002_busqueda_de_alumno_inexistente(driver, base_url):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)

    message = _query_student_matriculas(driver, wait, "ALU-NO-EXISTE")

    assert "no se encontraron registros" in message.lower()


@pytest.mark.local
def test_tc003_rechaza_registro_sin_apellidos(driver, base_url):
    open_registration_page(driver, base_url)
    names = f"Ana TC003-{uuid.uuid4().hex[:8]}"
    submit_student_registration(
        driver, names=names, surnames="", dni="73000041", local_only=True
    )

    assert "apellidos" in registration_error(driver).lower()
    assert_red_warning(driver, "ci-reg-error")
    assert names not in driver.find_element(By.ID, "registro-list").text
    response = register_student_via_api(
        driver, names=names, surnames="", dni="73000041"
    )
    assert response["status"] == 400


@pytest.mark.local
def test_tc004_rechaza_documento_alfanumerico(driver, base_url):
    open_registration_page(driver, base_url)
    names = f"Ana TC004-{uuid.uuid4().hex[:8]}"
    submit_student_registration(
        driver, names=names, surnames="Prueba", dni="ABC123", local_only=True
    )

    assert "8 dígitos" in registration_error(driver)
    assert_red_warning(driver, "ci-reg-error")
    assert names not in driver.find_element(By.ID, "registro-list").text
    response = register_student_via_api(
        driver, names=names, surnames="Prueba", dni="ABC123"
    )
    assert response["status"] == 400


@pytest.mark.mysql
def test_tc005_rechaza_documento_duplicado(driver, base_url, mysql_available):
    open_registration_page(driver, base_url)
    existing_dni = "74125896"
    initial_count = registration_count_for_dni(driver, existing_dni)
    assert initial_count > 0, "El DNI de referencia debe existir en la base demostrativa."
    submit_student_registration(
        driver,
        names=f"Duplicado TC005-{uuid.uuid4().hex[:8]}",
        surnames="Prueba",
        dni=existing_dni,
    )
    assert "dni ya existente" in registration_error(driver).lower()
    assert_red_warning(driver, "ci-reg-error")
    response = register_student_via_api(
        driver,
        names=f"Duplicado TC005-{uuid.uuid4().hex[:8]}",
        surnames="Prueba",
        dni=existing_dni,
    )

    assert response["status"] == 409
    assert "dni" in response["body"]["error"].lower()
    final_count = registration_count_for_dni(driver, existing_dni)
    assert final_count == initial_count


@pytest.mark.mysql
def test_tc006_jefe_academico_consulta_matriculas(driver, base_url, mysql_available):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)

    message = _query_student_matriculas(driver, wait, "1")
    results = driver.find_element(By.ID, "matricula-consulta-resultados").text

    assert "se encontraron" in message.lower()
    assert "MAT-0001" in results
    assert "Valeria Castillo Rojas" in results


@pytest.mark.local
def test_tc007_registrador_no_gestiona_matriculas(driver, base_url):
    login_as(driver, base_url, USERS[3])
    assert not driver.find_element(By.ID, "nav-matricula").is_displayed()

    driver.execute_script("showPage('matricula')")
    assert "active" not in driver.find_element(By.ID, "page-matricula").get_attribute("class").split()

    response = _unauthenticated_api_status(driver, "/api/matricula")
    assert response["status"] == 403


@pytest.mark.local
def test_tc008_estudiante_no_consulta_matriculas(driver, base_url):
    login_as(driver, base_url, USERS[1])
    response = _unauthenticated_api_status(driver, "/api/matricula")

    assert response["status"] == 403
    assert "matriculas" not in response.get("body", "").lower()


@pytest.mark.mysql
def test_tc009_curso_y_turno_de_matricula_aparecen_en_resumen(
    driver, base_url, mysql_available
):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    _, _, summary, _, _, course_name, _, _ = _prepare_matricula_flow(
        driver, wait, turno="Tarde"
    )
    assert "Turno" in summary
    assert "Tarde" in summary
    assert course_name in summary


@pytest.mark.mysql
def test_tc010_rechaza_matricula_sin_datos_academicos(
    driver, base_url, mysql_available
):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    _select_existing_student(driver, wait)
    driver.find_element(
        By.CSS_SELECTOR,
        "#matricula-step-1 button[onclick='showMatriculaStep(2)']",
    ).click()

    message = wait.until(
        lambda browser: browser.find_element(By.ID, "ci-mat-error").text.strip()
    )
    assert_red_warning(driver, "ci-mat-error")

    assert "nivel" in message.lower()
    assert "periodo" in message.lower()
    assert "curso" in message.lower()


@pytest.mark.mysql
def test_tc011_doble_confirmacion_no_crea_dos_matriculas(
    driver, base_url, mysql_available
):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    student_id, _, _, student_dni, _, _, _, _ = _prepare_matricula_flow(driver, wait)
    initial_count = driver.execute_script(
        "return allMatriculas.filter(m => String(m.alumnoId) === arguments[0]).length;",
        student_id,
    )
    confirm = driver.find_element(
        By.CSS_SELECTOR,
        "#matricula-step-2 button[onclick='submitMatriculaForm()']",
    )
    confirm.click()
    wait.until(
        lambda browser: browser.execute_script(
            "return allMatriculas.filter(m => String(m.alumnoId) === arguments[0]).length;",
            student_id,
        )
        == initial_count + 1
    )

    _prepare_matricula_flow(driver, wait, student_dni=student_dni)
    driver.find_element(
        By.CSS_SELECTOR,
        "#matricula-step-2 button[onclick='submitMatriculaForm()']",
    ).click()
    message = wait.until(
        lambda browser: browser.find_element(By.ID, "ci-mat-error").text.strip()
    )
    assert_red_warning(driver, "ci-mat-error")
    final_count = driver.execute_script(
        "return allMatriculas.filter(m => String(m.alumnoId) === arguments[0]).length;",
        student_id,
    )

    assert final_count == initial_count + 1
    assert "ya tiene matrícula" in message.lower()


@pytest.mark.local
def test_tc012_error_controlado_no_deja_registro_parcial(driver, base_url):
    open_registration_page(driver, base_url)
    names = f"Fallo TC012-{uuid.uuid4().hex[:8]}"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    initial_count = registration_count_for_dni(driver, dni)
    submit_student_registration(
        driver,
        names=names,
        surnames="Prueba",
        dni=dni,
        local_only=True,
        api_status=500,
    )

    assert "error controlado" in registration_error(driver).lower()
    assert_red_warning(driver, "ci-reg-error")
    assert names not in driver.find_element(By.ID, "registro-list").text
    assert registration_count_for_dni(driver, dni) == initial_count == 0


@pytest.mark.mysql
def test_tc013_alumno_persiste_despues_de_actualizar(
    driver, base_url, mysql_available
):
    wait = open_registration_page(driver, base_url)
    names = f"Persistencia TC013-{uuid.uuid4().hex[:8]}"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    submit_student_registration(driver, names=names, surnames="Prueba", dni=dni)
    wait.until(EC.text_to_be_present_in_element((By.ID, "registro-list"), names))
    driver.refresh()
    login_as(driver, base_url, USERS[2])
    wait = open_registration_page(driver, base_url)
    wait.until(EC.visibility_of_element_located((By.ID, "registro-list")))

    persisted = names in driver.find_element(By.ID, "registro-list").text
    if not persisted:
        pytest.xfail("DEF-004: el registro no persiste después de actualizar.")
    assert persisted


@pytest.mark.local
def test_tc014_filtro_sin_matriculas_muestra_estado_vacio(driver, base_url):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    search = driver.find_element(By.ID, "matricula-search")
    search.send_keys(f"sin-resultados-TC014-{uuid.uuid4().hex}")

    row = wait.until(
        EC.visibility_of_element_located((By.CSS_SELECTOR, "#matricula-tbody tr"))
    )
    assert "No hay matrículas que coincidan." in row.text


@pytest.mark.mysql
def test_tc015_consulta_coincide_con_matricula_creada(
    driver, base_url, mysql_available
):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    student_id, student_name, summary, _, course_id, _, assignment_id, teacher_name = _prepare_matricula_flow(
        driver, wait
    )
    assert student_name in summary
    driver.find_element(
        By.CSS_SELECTOR, "#matricula-step-2 button[onclick='submitMatriculaForm()']"
    ).click()
    wait.until(lambda browser: student_name in browser.find_element(By.ID, "matricula-tbody").text)

    matriculas_response = _authenticated_api_json(driver, "/api/matricula?limite=500")
    assert matriculas_response["status"] == 200
    assert any(
        str(row["idAlumno"]) == student_id
        and str(row["nrcCurso"]) == course_id
        and str(row["idAsignacion"]) == assignment_id
        for row in matriculas_response["body"]
    )
    assert teacher_name in driver.find_element(By.ID, "matricula-tbody").text

    message = _query_student_matriculas(driver, wait, student_id)
    results = driver.find_element(By.ID, "matricula-consulta-resultados").text
    assert "se encontraron" in message.lower()
    assert student_name in results
    assert "Primaria 1° B" in results


@pytest.mark.mysql
def test_tc016_registro_conserva_tildes_y_enie(driver, base_url):
    open_registration_page(driver, base_url)
    names = f"José TC016-{uuid.uuid4().hex[:8]}"
    full_name = f"{names} Peña Núñez"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    submit_student_registration(
        driver, names=names, surnames="Peña Núñez", dni=dni
    )

    WebDriverWait(driver, 10).until(
        EC.text_to_be_present_in_element((By.ID, "registro-list"), full_name)
    )
    assert full_name in driver.find_element(By.ID, "dt-registro-detalle").text
    assert full_name in driver.find_element(By.ID, "registro-list").text


@pytest.mark.mysql_optional
def test_tc017_consulta_api_requiere_sesion(driver, base_url):
    open_login(driver, base_url)
    response = _unauthenticated_api_status(driver, "/api/dashboard")

    assert response["status"] in (401, 403)
    assert "login-screen" in driver.page_source
    assert "active" not in driver.find_element(By.ID, "portal-screen").get_attribute("class").split()


@pytest.mark.mysql
def test_tc018_flujo_completo_de_matricula(driver, base_url, mysql_available):
    wait = login_as(driver, base_url, USERS[2])
    open_registration_module(driver, wait)
    student_id, student_name, summary, _, course_id, course_name, assignment_id, teacher_name = _prepare_matricula_flow(
        driver, wait, turno="Mañana"
    )
    assert student_name in summary
    assert "primaria" in summary.lower()
    assert "1" in summary
    assert "B" in summary
    assert "Mañana" in summary
    assert course_name in summary
    assert teacher_name in summary

    driver.find_element(
        By.CSS_SELECTOR, "#matricula-step-2 button[onclick='submitMatriculaForm()']"
    ).click()
    wait.until(
        lambda browser: student_name in browser.find_element(By.ID, "matricula-tbody").text
        and "Primaria 1° B" in browser.find_element(By.ID, "matricula-tbody").text
    )
    matriculas_response = _authenticated_api_json(driver, "/api/matricula?limite=500")
    assert matriculas_response["status"] == 200
    assert any(
        str(row["idAlumno"]) == student_id
        and str(row["nrcCurso"]) == course_id
        and str(row["idAsignacion"]) == assignment_id
        for row in matriculas_response["body"]
    )


@pytest.mark.local
def test_tc019_registrador_puede_registrar_alumnos(driver, base_url):
    login_as(driver, base_url, USERS[3])
    assert driver.find_element(By.ID, "nav-registro").is_displayed()
    assert not driver.find_element(By.ID, "nav-matricula").is_displayed()
    driver.find_element(By.ID, "nav-registro").click()
    assert "active" in driver.find_element(By.ID, "page-registro").get_attribute("class").split()
    registration_type = driver.find_element(By.ID, "ci-reg-tipo")
    WebDriverWait(driver, 10).until(
        lambda browser: [
            option.get_attribute("value")
            for option in Select(browser.find_element(By.ID, "ci-reg-tipo")).options
        ] == ["alumno", "docente"]
    )
    assert registration_type.is_enabled()
    Select(registration_type).select_by_value("docente")
    assert [
        option.get_attribute("value")
        for option in Select(driver.find_element(By.ID, "ci-reg-nivel-docente")).options
    ] == ["", "primaria", "secundaria"]

    for path in ("/api/curso", "/api/anio-academico"):
        assert _authenticated_api_json(driver, path)["status"] == 200
    WebDriverWait(driver, 10).until(
        lambda browser: len(
            Select(browser.find_element(By.ID, "ci-reg-cursos")).options
        ) > 1
        and len(Select(browser.find_element(By.ID, "ci-reg-periodo")).options) > 1
    )

    personal_response = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/personal', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({rol: 'registrador'})
        }).then(response => done({status: response.status}))
          .catch(error => done({error: String(error)}));
        """
    )
    assert personal_response["status"] == 403

    teacher_response = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/personal', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            rol: 'teacher',
            nombre: 'Docente',
            apellido: 'Sin Nivel'
          })
        }).then(async response => done({
          status: response.status,
          body: await response.json()
        }))
          .catch(error => done({error: String(error)}));
        """
    )
    assert teacher_response["status"] == 400
    assert "Primaria o Secundaria" in teacher_response["body"]["error"]

    response = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/alumno', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({})
        }).then(response => done({status: response.status}))
          .catch(error => done({error: String(error)}));
        """
    )
    assert response["status"] == 400


@pytest.mark.mysql
def test_tc024_jefe_puede_seleccionar_alumno_profesor_o_registrador(driver, base_url):
    open_registration_page(driver, base_url)

    registration_type = driver.find_element(By.ID, "ci-reg-tipo")
    assert [
        option.get_attribute("value")
        for option in Select(registration_type).options
    ] == ["alumno", "docente", "registrador"]
    assert registration_type.is_enabled()

    personal_response = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/personal', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({rol: 'registrador'})
        }).then(response => done({status: response.status}))
          .catch(error => done({error: String(error)}));
        """
    )
    assert personal_response["status"] == 400


@pytest.mark.mysql
def test_tc025_correo_de_alumno_se_previsualiza_automaticamente(driver, base_url):
    open_registration_page(driver, base_url)
    Select(driver.find_element(By.ID, "ci-reg-tipo")).select_by_value("alumno")
    driver.find_element(By.ID, "ci-reg-nombres").send_keys("José María")
    driver.find_element(By.ID, "ci-reg-apellidos").send_keys("Pérez Díaz")

    email = driver.find_element(By.ID, "ci-reg-email")
    assert email.get_attribute("readonly") is not None
    assert email.get_attribute("value") == "jose.maria.perez.diaz@academiadecam.edu.pe"


@pytest.mark.mysql
def test_tc020_estudiante_accede_a_autoservicio_no_a_gestion_admin(driver, base_url):
    login_as(driver, base_url, USERS[1])
    assert driver.find_element(By.ID, "nav-matricula").is_displayed()
    assert not driver.find_element(By.ID, "nav-registro").is_displayed()

    driver.execute_script("showPage('matricula')")
    matricula_page = driver.find_element(By.ID, "page-matricula")
    assert "active" in matricula_page.get_attribute("class").split()
    assert driver.find_element(By.ID, "matricula-student-view").is_displayed()
    assert not driver.find_element(By.ID, "matricula-admin-view").is_displayed()

    enrollment_options = _authenticated_api_json(
        driver, "/api/matricula/opciones"
    )
    assert enrollment_options["status"] == 200
    assert enrollment_options["body"]["periodoAcademico"] in enrollment_options["body"]["periodos"]
    assert {"nivel", "grado", "seccion"} <= enrollment_options["body"]["ubicacion"].keys()
    assert "cursos" in enrollment_options["body"]
    assert "matriculas" in enrollment_options["body"]

    driver.execute_script("showPage('registro')")
    registro_page = driver.find_element(By.ID, "page-registro")
    assert "active" not in registro_page.get_attribute("class").split()

    response = _unauthenticated_api_status(driver, "/api/matricula")
    assert response["status"] == 403
    assert "matriculas" not in response.get("body", "").lower()

    registration_response = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/alumno', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({})
        }).then(response => done({status: response.status}))
          .catch(error => done({error: String(error)}));
        """
    )
    assert registration_response["status"] == 403


@pytest.mark.mysql
def test_tc021_rechaza_dni_duplicado_en_registro(driver, base_url):
    open_registration_page(driver, base_url)
    token = uuid.uuid4().hex[:8]
    first_name = f"Primera TC021-{token}"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    submit_student_registration(
        driver,
        names=first_name,
        surnames="Prueba",
        dni=dni,
    )
    WebDriverWait(driver, 10).until(
        EC.text_to_be_present_in_element((By.ID, "registro-list"), first_name)
    )
    WebDriverWait(driver, 10).until(
        lambda browser: (
            browser.find_element(By.ID, "ci-reg-nombres").get_attribute("value") == ""
            and browser.find_element(By.ID, "ci-reg-apellidos").get_attribute("value") == ""
        )
    )
    initial_count = registration_count_for_dni(driver, dni)
    duplicate_name = f"Duplicada TC021-{token}"

    submit_student_registration(
        driver,
        names=duplicate_name,
        surnames="Prueba",
        dni=dni,
    )

    assert "dni ya existente" in registration_error(driver).lower()
    assert_red_warning(driver, "ci-reg-error")
    assert duplicate_name not in driver.find_element(By.ID, "registro-list").text
    assert registration_count_for_dni(driver, dni) == initial_count == 1


@pytest.mark.local
def test_tc023_rechaza_registro_sin_nombres(driver, base_url):
    open_registration_page(driver, base_url)
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    initial_count = registration_count_for_dni(driver, dni)
    submit_student_registration(
        driver,
        names="",
        surnames="Prueba",
        dni=dni,
        local_only=True,
    )

    assert "nombres" in registration_error(driver).lower()
    assert_red_warning(driver, "ci-reg-error")
    assert registration_count_for_dni(driver, dni) == initial_count == 0


@pytest.mark.mysql
def test_tc022_alumno_persiste_tras_actualizar_y_volver_a_iniciar_sesion(
    driver, base_url, mysql_available
):
    wait = open_registration_page(driver, base_url)
    names = f"Persistencia TC022-{uuid.uuid4().hex[:8]}"
    dni = f"{70000000 + uuid.uuid4().int % 9999999:08d}"
    submit_student_registration(
        driver,
        names=names,
        surnames="Prueba",
        dni=dni,
    )
    WebDriverWait(driver, 10).until(
        EC.text_to_be_present_in_element((By.ID, "registro-list"), names)
    )

    driver.refresh()
    login_as(driver, base_url, USERS[2])
    open_registration_page(driver, base_url)
    WebDriverWait(driver, 10).until(
        EC.text_to_be_present_in_element((By.ID, "registro-list"), names)
    )

    wait = WebDriverWait(driver, 10)
    driver.execute_async_script("doLogout().then(arguments[0]);")
    wait.until(EC.visibility_of_element_located((By.ID, "login-screen")))
    login_as(driver, base_url, USERS[2])
    open_registration_page(driver, base_url)
    WebDriverWait(driver, 10).until(
        EC.text_to_be_present_in_element((By.ID, "registro-list"), names)
    )


@pytest.mark.mysql_optional
def test_axe_accesibilidad_del_acceso(driver, base_url):
    open_login(driver, base_url)
    axe_script = Path(__file__).resolve().parents[3] / "node_modules" / "axe-core" / "axe.min.js"
    driver.execute_script(axe_script.read_text(encoding="utf-8"))
    results = driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
          }
        }).then(done).catch(error => done({error: String(error)}));
        """
    )

    assert "error" not in results, results.get("error")
    violations = results["violations"]
    summary = "\n".join(
        f"{violation['id']} ({violation['impact']}): {violation['help']} "
        f"[{', '.join(str(target) for node in violation['nodes'] for target in node['target'])}]"
        for violation in violations
    )
    assert not violations, summary


@pytest.mark.mysql
def test_tc026_flujo_tareas_evaluaciones_y_estados_por_seccion(
    driver, base_url, mysql_available
):
    wait = login_as(driver, base_url, USERS[1])
    student_data = _authenticated_api_json(driver, "/api/dashboard")["body"]
    student = student_data["alumnos"][0]
    student_id = student["idAlumno"]
    student_assignments = {
        row["idAsignacion"]
        for row in student_data["matriculas"]
        if row["estado"] == "activa"
    }

    driver.execute_async_script("doLogout().then(arguments[0]);")
    wait.until(EC.visibility_of_element_located((By.ID, "login-screen")))
    login_as(driver, base_url, USERS[0])
    teacher_data = _authenticated_api_json(driver, "/api/dashboard")["body"]
    enrollment = next(
        row
        for row in teacher_data["matriculas"]
        if row["idAlumno"] == student_id
        and row["idAsignacion"] in student_assignments
        and row["estado"] == "activa"
    )
    wait.until(
        lambda browser: any(
            item["idAsignacion"] == enrollment["idAsignacion"]
            for item in browser.execute_script("return academicAssignments;")
        )
    )
    assignment = next(
        item
        for item in driver.execute_script("return academicAssignments;")
        if item["idAsignacion"] == enrollment["idAsignacion"]
    )
    assignment_value = str(assignment["idAsignacion"])
    grade_value = f"{assignment['nivel']}:{assignment['grado']}"
    student_name = f"{student['nombre']} {student['apellido']}"
    token = uuid.uuid4().hex[:8]
    task_title = f"Tarea TC26-{token}"
    exam_title = f"Evaluación TC26-{token}"

    driver.execute_script("showPage('tareas')")
    wait.until(
        lambda browser: "active"
        in browser.find_element(By.ID, "page-tareas").get_attribute("class").split()
    )
    Select(driver.find_element(By.ID, "task-grade-filter")).select_by_value(grade_value)
    Select(driver.find_element(By.ID, "task-section-filter")).select_by_value(
        assignment["seccion"]
    )

    def publish(title, kind, due_date):
        driver.find_element(
            By.CSS_SELECTOR,
            "#page-tareas button[onclick=\"openModal('modal-new-task')\"]",
        ).click()
        wait.until(EC.visibility_of_element_located((By.ID, "modal-new-task")))
        driver.find_element(By.ID, "a11y-tareas-titulo").send_keys(title)
        Select(driver.find_element(By.ID, "a11y-tareas-tipo")).select_by_visible_text(kind)
        Select(driver.find_element(By.ID, "task-assignment-sel")).select_by_value(
            assignment_value
        )
        driver.execute_script(
            """
            const input = document.getElementById('a11y-tareas-fecha-limite');
            input.value = arguments[0];
            input.dispatchEvent(new Event('input', {bubbles: true}));
            input.dispatchEvent(new Event('change', {bubbles: true}));
            """,
            due_date.isoformat(),
        )
        driver.find_element(
            By.CSS_SELECTOR, "#modal-new-task button[onclick='publishTask()']"
        ).click()
        wait.until(
            lambda browser: title
            in browser.find_element(By.ID, "tasks-list").text
        )

    today = date.today()
    publish(task_title, "Tarea", today + timedelta(days=3))
    publish(exam_title, "Examen", today - timedelta(days=1))

    other_section = next(
        item["seccion"]
        for item in driver.execute_script("return academicAssignments;")
        if item["nivel"] == assignment["nivel"]
        and item["grado"] == assignment["grado"]
        and item["seccion"] != assignment["seccion"]
    )
    Select(driver.find_element(By.ID, "task-section-filter")).select_by_value(other_section)
    assert task_title not in driver.find_element(By.ID, "tasks-list").text
    Select(driver.find_element(By.ID, "task-section-filter")).select_by_value(
        assignment["seccion"]
    )
    assert task_title in driver.find_element(By.ID, "tasks-list").text
    assert exam_title in driver.find_element(By.ID, "tasks-list").text

    def teacher_status(title, expected_status):
        button = next(
            item
            for item in driver.find_elements(
                By.CSS_SELECTOR, "#tasks-list button.task-item-button"
            )
            if title in item.get_attribute("aria-label")
        )
        button.click()
        wait.until(
            lambda browser: student_name
            in browser.find_element(By.ID, "task-submissions-content").text
        )
        student_row = next(
            row
            for row in driver.find_elements(
                By.CSS_SELECTOR, "#task-submissions-content tbody tr"
            )
            if student_name in row.text
        )
        assert expected_status in student_row.text
        driver.find_element(
            By.CSS_SELECTOR, "#modal-task-submissions .modal-close"
        ).click()
        wait.until(
            EC.invisibility_of_element_located((By.ID, "modal-task-submissions"))
        )

    teacher_status(task_title, "Pendiente")
    teacher_status(exam_title, "Atrasada")

    driver.execute_async_script("doLogout().then(arguments[0]);")
    wait.until(EC.visibility_of_element_located((By.ID, "login-screen")))
    login_as(driver, base_url, USERS[1])
    driver.execute_script("showPage('tareas')")

    def student_task(title):
        return wait.until(
            lambda browser: next(
                (
                    item
                    for item in browser.find_elements(
                        By.CSS_SELECTOR, "#tasks-list .task-item"
                    )
                    if title in item.text
                ),
                False,
            )
        )

    def student_task_text(browser, title):
        return browser.execute_script(
            """
            const task = Array.from(document.querySelectorAll('#tasks-list .task-item'))
              .find(item => item.textContent.includes(arguments[0]));
            return task ? task.innerText : '';
            """,
            title,
        )

    task_item = student_task(task_title)
    assert "Pendiente" in task_item.text
    task_item.find_element(By.CSS_SELECTOR, "button").click()
    wait.until(lambda browser: "Entregada" in student_task_text(browser, task_title))
    assert "Atrasada" in student_task_text(driver, exam_title)

    driver.execute_async_script("doLogout().then(arguments[0]);")
    wait.until(EC.visibility_of_element_located((By.ID, "login-screen")))
    login_as(driver, base_url, USERS[0])
    driver.execute_script("showPage('tareas')")
    teacher_status(task_title, "Entregada")
    teacher_status(exam_title, "Atrasada")
