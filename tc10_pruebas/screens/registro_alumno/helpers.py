from datetime import date

from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support.ui import Select

from tc10_pruebas.selenium_helpers import USERS, login_as


def open_registration_page(driver, base_url):
    wait = login_as(driver, base_url, USERS[2])
    wait.until(EC.element_to_be_clickable((By.ID, "nav-registro"))).click()
    wait.until(
        lambda browser: "active"
        in browser.find_element(By.ID, "page-registro").get_attribute("class").split()
    )
    return wait


def _test_birth_date():
    today = date.today()
    return date(today.year - 7, 1, 1).isoformat()


def submit_student_registration(
    driver,
    *,
    names,
    surnames,
    dni,
    local_only=False,
    api_status=503,
):
    if local_only:
        driver.execute_script(
            """
            window.__tc10OriginalFetch = window.fetch.bind(window);
            window.fetch = (input, init) => String(input).endsWith('/api/alumno')
              ? Promise.resolve(new Response(
                  JSON.stringify({error: 'Error controlado de prueba.'}),
                  {status: arguments[0], headers: {'Content-Type': 'application/json'}}
                ))
              : window.__tc10OriginalFetch(input, init);
            """,
            api_status,
        )
    driver.find_element(By.ID, "ci-reg-tipo").send_keys("alumno")
    driver.find_element(By.ID, "ci-reg-nombres").send_keys(names)
    driver.find_element(By.ID, "ci-reg-apellidos").send_keys(surnames)
    driver.find_element(By.ID, "ci-reg-dni").send_keys(dni)
    digits_only = "".join(character for character in dni if character.isdigit())
    driver.find_element(By.ID, "ci-reg-tel").send_keys(
        f"999{digits_only[-6:].zfill(6)}"
    )
    driver.find_element(By.ID, "ci-reg-direccion").send_keys("Direccion ficticia de prueba")
    driver.find_element(By.ID, "ci-reg-procedencia").send_keys("Procedencia ficticia de prueba")
    Select(driver.find_element(By.ID, "ci-reg-sexo")).select_by_value(
        "M" if digits_only and int(digits_only[-1]) % 2 else "F"
    )
    driver.execute_script(
        """
        const input = document.getElementById('ci-reg-fechanac');
        input.value = arguments[0];
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        """,
        _test_birth_date(),
    )
    Select(driver.find_element(By.ID, "ci-reg-nivel")).select_by_value("primaria")
    WebDriverWait(driver, 10).until(
        lambda browser: not browser.find_element(
            By.ID, "ci-reg-grado"
        ).get_attribute("disabled")
    )
    Select(driver.find_element(By.ID, "ci-reg-grado")).select_by_value("1")
    Select(driver.find_element(By.ID, "ci-reg-seccionletra")).select_by_value("A")
    driver.find_element(By.ID, "ci-reg-apoderado").send_keys("Apoderado de prueba")
    apoderado_dni = f"{(int(digits_only or '0') + 10_000_000) % 100_000_000:08d}"
    driver.find_element(By.ID, "ci-reg-apo-dni").send_keys(apoderado_dni)
    driver.find_element(By.ID, "ci-reg-apo-tel").send_keys("999123456")
    driver.find_element(By.ID, "ci-reg-apo-email").send_keys(
        f"apoderado.{apoderado_dni}@example.invalid"
    )
    driver.find_element(By.ID, "ci-reg-apo-observaciones").send_keys(
        "Dato ficticio de prueba automatizada"
    )
    driver.find_element(
        By.CSS_SELECTOR, "#page-registro button[onclick='submitRegistroForm()']"
    ).click()
    if local_only:
        driver.execute_script(
            """
            window.fetch = window.__tc10OriginalFetch;
            delete window.__tc10OriginalFetch;
            """
        )


def registration_error(driver):
    return WebDriverWait(driver, 10).until(
        lambda browser: browser.find_element(By.ID, "ci-reg-error").text.strip()
    )


def assert_red_warning(driver, element_id):
    aviso = driver.find_element(By.ID, element_id)
    assert aviso.is_displayed()
    assert aviso.get_attribute("role") == "alert"
    assert driver.execute_script(
        "return getComputedStyle(arguments[0]).color;", aviso
    ) == "rgb(185, 28, 28)"


def register_student_via_api(driver, *, names, surnames, dni):
    return driver.execute_async_script(
        """
        const done = arguments[arguments.length - 1];
        fetch('/api/alumno', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            nombre: arguments[0],
            apellido: arguments[1],
            dni: arguments[2],
            fechaNacimiento: arguments[3],
            nivel: 'primaria',
            grado: 1,
            seccion: 'A',
            apoderadoNombre: 'Apoderado de prueba',
            apoderadoTelefono: '999123456'
          })
        }).then(async response => done({
          status: response.status,
          body: await response.json()
        })).catch(error => done({error: String(error)}));
        """,
        names,
        surnames,
        dni,
        _test_birth_date(),
    )


def registration_count_for_dni(driver, dni):
    return driver.execute_script(
        "return allRegistros.filter(registro => String(registro.dni || '').trim() === arguments[0]).length;",
        dni,
    )
