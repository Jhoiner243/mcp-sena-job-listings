# Investigación de Zajuna

Comprobado el 17 de diciembre de 2026. La parte autenticada se verificó con **una sola cuenta de aprendiz**, la de la persona propietaria, con un curso de formación titulada virtual. Otros programas, regionales o roles pueden verse distintos.

## Resumen

- Zajuna es **Moodle**, en `https://zajuna.sena.edu.co/zajuna`, detrás de un portal PHP propio y un cortafuegos. La versión exacta no se publica y no se dedujo.
- No hay una API con token para aprendices: los servicios web están activos (`enablewebservices: 1`), pero el servicio móvil está apagado (`enablemobilewebservice: 0`).
- Método elegido: funciones AJAX de lectura de la propia interfaz más las páginas HTML que completan lo que AJAX no ofrece.

## Autorización

Las [condiciones de uso](https://historico.sena.edu.co/es-co/Paginas/politicasCondicionesUso.aspx) (copia del sitio histórico, que podría no ser la vigente) no mencionan el acceso automatizado. Sí prohíben interferir con el funcionamiento del sitio. El uso de AJAX se adoptó por decisión de la persona propietaria del proyecto; **no equivale a un permiso del SENA**.

La vía recomendable a futuro es pedir al SENA un servicio web de solo lectura con token por usuario. El servidor REST de Moodle ya está activo.

## Autenticación y sesión

| Aspecto | Hallazgo |
|---|---|
| Ingreso de aprendices | Formulario del portal: `controllers/login_user/lg.php` (tipo de documento, documento, contraseña) |
| Ingreso administrativo | `/zajuna/login/index.php`, con `logintoken` |
| OpenID | `/zajuna/auth/oidc/` figura como proveedor. No probado |
| Cookie | `MoodleSessionsenazajunav`, con `path=/zajuna/` |
| Sin sesión | Redirección 303 a `/zajuna/login/index.php` |
| Duración | 1799 segundos de inactividad según `core_session_time_remaining` |
| `sesskey` y usuario | En `M.cfg`, dentro de cada página |

## Endpoints

### `core_course_get_enrolled_courses_by_timeline_classification`
- **Método:** POST `/zajuna/lib/ajax/service.php?sesskey=…`
- **Autenticación:** cookie de sesión y `sesskey`.
- **Parámetros:** `offset`, `limit`, `classification` (`allincludinghidden`), `sort`.
- **Respuesta:** cursos con `id`, `fullname`, `shortname`, `idnumber` (la ficha, en el curso observado), fechas y categoría.
- **Paginación:** `nextoffset`. Con un solo curso, la paginación real no se ejercitó.
- **Limitaciones:** `hasprogress` es falso: Zajuna no publica avance.
- **Evidencia:** respuesta correcta en la prueba E2E.

### `core_courseformat_get_state`
- **Parámetros:** `courseid`.
- **Respuesta:** texto JSON con `section` (incluye `parent`) y `cm`.
- **Limitaciones:** las secciones ocultas no aparecen, pero sí sus hijas. Así se detectan las fases que el aprendiz aún no ve.
- **Evidencia:** 381 elementos y 156 secciones leídos.

### `core_calendar_get_action_events_by_timesort`
- **Parámetros:** `limitnum` (máximo 50), `timesortfrom`, `aftereventid`.
- **Respuesta:** eventos con fecha límite, incluidos los atrasados.
- **Paginación:** `aftereventid`. Con 16 eventos, no se ejercitó en real.
- **Limitaciones:** que un evento falte no prueba que se entregó, y los de foro aparecen sin confirmar si participaste. Por eso solo se usa para fechas.

### `core_session_time_remaining`
- **Respuesta:** `timeremaining`, en segundos.

### Páginas (GET, con cookie de sesión)

| Página | Aporta | Limitaciones |
|---|---|---|
| `/my/` | `sesskey` y usuario | — |
| `/course/view.php?id=` | Apertura y cierre por actividad | Más de 2 MB; omite secciones ocultas |
| `/mod/assign/index.php?id=` | Estado, fecha y nota de todas las tareas | No indica el intento |
| `/grade/report/user/index.php?id=` | Nota (A/D) y retroalimentación | Los cuestionarios enlazan a `grade.php`, no a `view.php` |
| `/mod/assign/view.php?id=` | Intentos, última modificación, prórroga | Registra una visita |
| `/mod/quiz/view.php?id=` | Intentos del cuestionario | Registra una visita; no abre el intento |
| `/mod/forum/view.php?id=` | Descripción y vencimiento | No permite confirmar la participación propia |
| `/mod/page/view.php?id=` | Enlace al PDF de la guía | Registra una visita |

### Documentos oficiales: `/Repositorio/….pdf`
- Públicos: se descargan sin sesión.
- La **guía de aprendizaje** tiene un apartado por evidencia con qué entregar, formato y extensión, y declara competencias y resultados de aprendizaje.
- El **instrumento de evaluación** (`IE-<código>.pdf`) trae criterios y resultado asociado.
- Se abren con botones `window.open(...)`, no con enlaces normales.
- **Evidencia:** cinco guías de formación y cuatro de inducción leídas.

## Estados observados

| Texto en Zajuna | Estado del conector |
|---|---|
| Enviado para calificar | `submitted` |
| Borrador (no enviado) | `draft` |
| Reabierto | `reopened` |
| No entregado, Sin entrega, Todavía no se han realizado envíos | `none` |
| Finalizado (cuestionario) | `submitted` |
| En curso (cuestionario) | `draft`. Texto estándar de Moodle, **no observado** en la cuenta |
| Cualquier otro | `unknown` |

Dos combinaciones reales que conviene conocer: un **borrador con nota «A»**, que se trata como calificado, y una tarea **reabierta que ya tiene «A»**, que se informa como reabierta con la recomendación de consultar al instructor.

## No verificado

Ingreso con OpenID, cuentas con varios cursos, tareas grupales, otros tipos de actividad evaluable (taller, lección, SCORM) y cursos cortos.
