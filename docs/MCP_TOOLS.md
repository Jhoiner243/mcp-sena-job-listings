# Herramientas, recursos y prompt MCP

> Archivo generado con `bun run docs:tools`. No lo edites a mano.

- Las consultas académicas actualizan los datos si superaron el tiempo de caché e incluyen `dataStatus` (última sincronización, si está desactualizada y avisos) y `notice` (el contenido de Zajuna no es confiable).
- Los errores llegan con `isError: true` y `{"error": {"code", "message"}}`, con un mensaje apto para el estudiante.
- Ninguna herramienta escribe en Zajuna. Las marcadas «cambia datos locales» solo afectan a este equipo.
- Ninguna acepta un perfil o usuario: el perfil se fija al arrancar el servidor.

## Herramientas

### `zajuna_auth_status`

**Estado de la sesión.** Comprueba si la sesión de Zajuna del estudiante está activa. Úsala después de zajuna_login para saber si ya terminó de entrar.

Sin parámetros.

Devuelve: `state`, `message`, `profile`, `sessionCreatedAt`, `lastVerifiedAt`, `lastLoginError`.

### `zajuna_login`

**Iniciar sesión en Zajuna.** Abre una ventana del navegador en el equipo del estudiante para que entre a Zajuna por sí mismo. Responde de inmediato: consulta zajuna_auth_status para saber cuándo terminó. NUNCA pidas al estudiante su contraseña ni su documento en la conversación.

_Cambia datos locales._

Sin parámetros.

Devuelve: `state`, `message`, `profile`, `sessionCreatedAt`, `lastVerifiedAt`, `lastLoginError`.

### `zajuna_logout`

**Cerrar sesión local.** Elimina la sesión de Zajuna guardada en este equipo. Con deleteData=true borra también cursos, actividades, notas y preferencias guardadas; hazlo solo si el estudiante lo pide expresamente.

_Cambia datos locales._

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `deleteData` | boolean | No | Por defecto: `false`. |

Devuelve: `sessionRemoved`, `dataRemoved`, `message`.

### `zajuna_refresh_session`

**Comprobar y prolongar la sesión.** Visita el área personal de Zajuna, lo que prolonga una sesión que siga viva. Una sesión expirada no se puede renovar: requiere zajuna_login.

Sin parámetros.

Devuelve: `state`, `message`, `profile`, `sessionCreatedAt`, `lastVerifiedAt`, `lastLoginError`, `minutesRemaining` (Minutos de inactividad que Zajuna admite antes de cerrar la sesión).

### `get_my_courses`

**Mis cursos.** Lista todos los cursos de Zajuna del estudiante con ficha, estado y un resumen de entregas por curso.

Sin parámetros.

Devuelve: `total`, `courses`.

### `get_course_details`

**Detalle de un curso.** Información de un curso: ficha, fechas, fases y resumen de entregas.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | Sí |  |

Devuelve: `course`, `summary`, `notVisibleActivities` (Tareas en secciones que Zajuna todavía no muestra al aprendiz), `phases`.

### `get_course_activities`

**Actividades de un curso.** Actividades evaluables de un curso con su estado de entrega. Se puede filtrar por fase del proyecto (Análisis, Planeación, Ejecución, Evaluación).

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | Sí |  |
| `projectPhase` | `Análisis`, `Planeación`, `Ejecución`, `Evaluación` | No |  |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`.

### `get_training_information`

**Información de formación.** Programa, ficha, fases, competencias y resultados de aprendizaje (RAP). Los nombres salen de las guías de aprendizaje oficiales enlazadas en el curso; la primera consulta puede tardar unos segundos.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No |  |

Devuelve: `courses`, `note`.

### `get_all_activities`

**Todas mis actividades.** Todas las actividades evaluables de todos los cursos, con su estado. Para contar usa «summary», no la página de resultados.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `status` | `not_submitted`, `draft`, `submitted`, `graded`, `reopened`, `overdue`, `unknown` | No |  |
| `includeNotVisible` | boolean | No | Por defecto: `false`. Incluye tareas de secciones que Zajuna aún no muestra al aprendiz |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`, `summary`, `notVisibleCount`.

### `get_pending_tasks`

**Mis pendientes.** Actividades realmente pendientes: no entregadas, en borrador, reabiertas o vencidas sin entregar. No incluye las de estado desconocido (se cuentan en unknownCount). Con includeInstructions=true añade las instrucciones de cada una (de la guía de aprendizaje si está disponible) para poder resumirlas.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `includeInstructions` | boolean | No | Por defecto: `false`. Abre cada actividad en Zajuna; máximo 10 por página |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`, `withoutDueDate`, `unknownCount`, `notVisibleCount`.

### `get_overdue_tasks`

**Vencidas.** Actividades cuya fecha límite pasó y que Zajuna confirma como no entregadas. Vencida no significa que ya no se reciba: eso lo decide el instructor.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`.

### `get_submitted_tasks`

**Entregadas.** Actividades que Zajuna confirma como entregadas o calificadas.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`.

### `get_ungraded_tasks`

**Entregadas sin calificación.** Actividades entregadas que no tienen una calificación visible en Zajuna.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`.

### `get_activity_details`

**Detalle de una actividad.** Descripción, fechas, estado, calificación y retroalimentación de una actividad, y por qué se clasificó así. Para las instrucciones completas usa get_evidence_instructions. Consulta la página en Zajuna, que lo registra como una visita. Si solo tienes el código de la evidencia, búscala antes con search_activities.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `activityId` | string | Sí |  |

Devuelve: `activity`, `evidence`, `submission`, `course`, `status`, `statusReason`, `pastDue`, `effectiveDueDate`, `relatedMaterials` (Guías y material de la misma sección o de su guía de aprendizaje), `warning`.

### `search_activities`

**Buscar actividades.** Busca por título, código de evidencia (p. ej. GA4-220501095-AA2), ficha, curso, fase o resultado de aprendizaje. Un código de actividad puede tener varias evidencias (EV01, EV02…).

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `query` | string | Sí |  |
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`.

### `get_evidence_instructions`

**Instrucciones completas de una evidencia.** Instrucciones detalladas de una evidencia: el apartado de la guía de aprendizaje oficial (qué entregar, formato, extensión) y el instrumento de evaluación (criterios y resultado de aprendizaje). Úsala cuando pregunten cómo hacer una evidencia o qué pide. Si solo tienes el código, búscala antes con search_activities.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `activityId` | string | Sí |  |

Devuelve: `title`, `evidenceCode`, `platformDescription` (Texto breve que aparece en la página de la actividad), `guide` (null = la guía no contiene un apartado para esta evidencia), `documents`, `missing` (Lo que no se pudo obtener; no lo completes con suposiciones).

### `get_weekly_tasks`

**Actividades de la semana.** Actividades que vencen en una semana (por defecto la actual, de lunes a domingo en la zona horaria configurada). Aparte devuelve las vencidas de antes y las pendientes sin fecha límite: menciónalas, porque también requieren atención.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `startDate` | string | No |  |
| `endDate` | string | No |  |
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `includeSubmitted` | boolean | No | Por defecto: `true`. |

Devuelve: `week`, `summary`, `tasks`, `overdueFromBefore`, `pendingWithoutDueDate`.

### `get_upcoming_deadlines`

**Próximas fechas límite.** Pendientes con fecha límite futura, de la más cercana a la más lejana. Las de estado desconocido se incluyen marcadas como unknown.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `days` | integer | No | Por defecto: `30`. |
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `limit` | integer | No | Por defecto: `40`. |
| `offset` | integer | No | Por defecto: `0`. |

Devuelve: `total` (Resultados que cumplen el filtro, antes de paginar), `nextOffset`, `tasks`, `pendingWithoutDueDate`.

### `get_today_tasks`

**Para hoy.** Lo que requiere atención hoy: lo que vence hoy, lo reabierto y lo vencido sin entregar.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |

Devuelve: `date`, `dueToday`, `reopened`, `overdue`.

### `get_task_calendar`

**Calendario de entregas.** Fechas límite agrupadas por día. Por defecto, las próximas cuatro semanas. Las pendientes sin fecha van aparte: no les asignes una.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `startDate` | string | No |  |
| `endDate` | string | No |  |
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `includeSubmitted` | boolean | No | Por defecto: `false`. |

Devuelve: `range`, `days`, `pendingWithoutDueDate`.

### `get_weekly_summary`

**Resumen semanal.** Resumen de la semana actual: qué vence, qué quedó vencido, qué no tiene fecha y las cinco prioridades principales.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |

Devuelve: `week`, `summary`, `overdueFromBefore`, `pendingWithoutDueDate`, `overall`, `tasks`, `topPriorities`.

### `generate_weekly_plan`

**Plan de estudio.** Ordena los pendientes por prioridad y los reparte en los días de la semana. Solo asigna horas si el estudiante indicó disponibilidad y estimaciones; lo que falte aparece en missingInputs. No inventes horas ni fechas.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `startDate` | string | No |  |
| `endDate` | string | No |  |
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `maxTasks` | integer | No | Por defecto: `10`. |
| `availability` | object | No | Horas libres por día, p. ej. {"monday": 2}. Pregúntalas al estudiante; no las supongas |
| `hoursByActivity` | object | No | Horas estimadas por activityId, dadas por el estudiante |
| `hoursByType` | object | No | Horas estimadas por tipo (assign, quiz, forum), dadas por el estudiante |

Devuelve: `week`, `tasks`, `days`, `unscheduled`, `missingInputs`, `notIncluded` (Pendientes que quedaron fuera por maxTasks).

### `get_next_priority`

**Qué hacer primero.** La actividad que conviene hacer primero, con el motivo, y las tres siguientes.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |

Devuelve: `next`, `then`, `unknownCount`.

### `estimate_workload`

**Carga de trabajo.** Suma las horas estimadas por el estudiante para sus pendientes. Las actividades sin estimación se cuentan aparte: no les inventes una duración.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `hoursByActivity` | object | No | Horas estimadas por activityId, dadas por el estudiante |
| `hoursByType` | object | No | Horas estimadas por tipo (assign, quiz, forum), dadas por el estudiante |

Devuelve: `pendingTasks`, `estimatedTasks`, `estimatedHours`, `withoutEstimate`, `method`.

### `get_academic_progress`

**Progreso académico.** Progreso observable: entregas por curso y fase, y cambios recientes. No es una evaluación oficial; los juicios definitivos están en SOFIA Plus.

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `courseId` | string | No | Limita la consulta a un curso (id de get_my_courses) |
| `changesSinceDays` | integer | No | Por defecto: `14`. |

Devuelve: `overall`, `courses`, `recentChanges`.

### `set_study_preferences`

**Preferencias de estudio.** Guarda en este equipo las horas disponibles por día, las estimaciones de tiempo y el primer día de la semana que indique el estudiante.

_Cambia datos locales._

| Parámetro | Tipo | Obligatorio | Detalle |
|---|---|---|---|
| `weekStart` | `monday`, `sunday` | No |  |
| `availability` | object | No | Horas libres por día, p. ej. {"monday": 2}. Pregúntalas al estudiante; no las supongas |
| `hoursByActivity` | object | No | Horas estimadas por activityId, dadas por el estudiante |
| `hoursByType` | object | No | Horas estimadas por tipo (assign, quiz, forum), dadas por el estudiante |

Devuelve: `preferences`.

### `sync_now`

**Actualizar ahora.** Vuelve a leer cursos, fechas, entregas y notas en Zajuna. Úsala si el estudiante pide datos actualizados o acaba de entregar algo. Se limita a una vez por minuto.

Sin parámetros.

Devuelve: `performed`, `outcome`, `coursesChecked`.

### `run_diagnostics`

**Diagnóstico.** Revisa instalación, sesión y lectura de Zajuna, y explica en lenguaje sencillo qué falla. Úsala cuando otra herramienta devuelva un error.

Sin parámetros.

Devuelve: `healthy`, `checks`.

## Recursos

| URI | Contenido |
|---|---|
| `sena://student/profile` | Perfil local y última sincronización, sin datos personales. |
| `sena://courses` | Cursos del estudiante. |
| `sena://activities` | Primeras 100 actividades evaluables y resumen. |
| `sena://tasks/pending` | Actividades pendientes confirmadas. |
| `sena://tasks/overdue` | Actividades vencidas sin entregar. |
| `sena://calendar/current-week` | Entregas de la semana actual y prioridades. |
| `sena://academic/summary` | Totales por curso. |
| `sena://courses/{courseId}` | Un curso y sus actividades. |

## Prompt

- `asistente_academico`: Prepara al asistente para organizar las entregas de Zajuna sin inventar información.
