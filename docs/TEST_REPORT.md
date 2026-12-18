# Informe de pruebas

Fecha: 17 de diciembre de 2026. Equipo: macOS, Bun 1.4.5, Node 22.23.2.

## Aprobadas contra Zajuna real

Con la cuenta de la persona propietaria, que inició sesión por sí misma. Comando: `bun run tests/e2e/real-account.ts`.

- Inicio de sesión asistido y sesión reutilizada por procesos posteriores.
- 25 de las 28 herramientas, los 8 recursos y el prompt, por STDIO. `zajuna_logout` y `set_study_preferences` solo se probaron simuladas, para no alterar la cuenta. `zajuna_login` no se invocó como herramienta: se probó con `bun run auth`, que usa el mismo código.
- Curso, actividades, fechas, estados, calificaciones y retroalimentación leídos sin errores.
- Coherencia: pendientes + entregadas + desconocidas = total, y los listados coinciden con el resumen.
- Lectura de la guía y del instrumento de evaluación de una evidencia, y de los resultados de aprendizaje de nueve guías.
- **Claude Code 2.1.346:** respondió sobre pendientes, prioridad e instrucciones de una evidencia.
- **Hermes Agent 0.22.5:** conecta y reconoce las herramientas (`hermes mcp test`). Ver pendientes.

## Aprobadas con simulación

`bun run test`: 132 pruebas contra un Moodle simulado, con la estructura observada y datos inventados. **No demuestran que Zajuna se comporte igual.**

| Área | Cubre |
|---|---|
| Unitarias | Estados, fechas y semana en Bogotá, códigos, priorización, reparto de horas, lectura de documentos |
| Integración | Sincronización, cambios e historial, paginación, varios cursos, reintentos, fallos parciales, sesión vencida, herramientas MCP, STDIO |
| Seguridad | Direcciones externas, redirecciones, perfiles, cambio de cuenta, cifrado en disco, logs, texto oculto, argumentos manipulados |

Se introdujeron seis errores a propósito. Las pruebas detectaron cinco; el sexto (ignorar el filtro por curso) reveló una carencia y se añadió una prueba.

## Paquete npm (0.1.1)

- `bun run test:dist`, con Node 22: versión, cabecera, comando desconocido sin escribir en stdout, `doctor` sin el aviso experimental de SQLite, `setup` con un navegador indicado y sin descargas, apretón de manos MCP por STDIO con stdout solo JSON-RPC y 28 herramientas.
- Tarball de `npm pack` instalado en una carpeta vacía: `npm audit --omit=dev` sin vulnerabilidades y `dist/cli.js` sin rutas locales.
- **Contra Zajuna real, con Node y el paquete instalado** (18-dic-2026): abrió el perfil cuya clave había creado Bun en el llavero de macOS, detectó Brave, la persona inició sesión en esa ventana y `SENA_E2E_CLI=… bun run tests/e2e/real-account.ts` dio «Todo correcto» con los mismos recuentos que con Bun.
- El mismo perfil sigue abriéndose con Bun, desde el código fuente y desde `dist/`.
- **No probado:** `npx` desde el registro con `0.1.1` (sin publicar), y la descarga de Chromium con `--no-shell` en un equipo sin navegador.

## Errores encontrados con datos reales y corregidos

En 0.1.1:

- Con `npx` (Node), un perfil creado con Bun no abría: la clave estaba en el llavero y Node no podía leerlo. Ahora ambos usan `@napi-rs/keyring`, que lee la misma entrada.
- `setup` descargaba Chromium aunque hubiera un navegador instalado, y además el «headless shell» (103 MB), que nunca se usa.
- Cada ejecución mostraba `ExperimentalWarning: SQLite`.

En 0.1.0:

1. La cookie de Moodle no se guardaba, por su ruta `/zajuna/`.
2. Los cuestionarios calificados aparecían sin nota, porque el libro de calificaciones los enlaza de otra forma.
3. Los resultados de aprendizaje de las guías de inducción se leían como competencias.
4. Una tarea reabierta que ya tenía «A» encabezaba las prioridades.

## Fallidas

Ninguna al cierre.

## Pendientes

| Qué falta | Motivo |
|---|---|
| Comparar una muestra de estados con lo que se ve en Zajuna | Debe hacerlo la persona propietaria |
| Conversación completa en Hermes | Esa instalación no tenía sesión con su proveedor de modelos |
| Claude Desktop | No se probó |
| Windows y Linux | No se probaron |
| Cuenta con varios cursos, otra ficha u otro programa | Solo hubo una cuenta, con un curso |
| Vencimiento real de la sesión | Solo simulado |
| Ingreso con OpenID | No se probó |

## Criterios de aceptación

| Criterio | Estado |
|---|---|
| Ingreso sin entregar la contraseña al modelo | Cumplido |
| La sesión se conserva | Cumplido, hasta que Zajuna la cierra |
| Cursos, actividades, instrucciones y fechas | Cumplido |
| Estado real de las entregas | Cumplido en foros calificados, tareas y cuestionarios. Falta la comparación humana |
| Distingue entregadas, pendientes, vencidas y desconocidas | Cumplido |
| Actividades sin fecha límite | Cumplido |
| Semana actual y detalle de evidencia | Cumplido |
| Todos los cursos | Cumplido con uno; varios, solo simulado |
| El planificador no inventa información | Cumplido |
| Los errores de sincronización se notifican | Cumplido, simulado |
| Aislamiento entre estudiantes | Cumplido, simulado |
| Funciona con Claude Code | Cumplido |
| Funciona con Hermes Agent | Parcial: conexión y herramientas |
| Documentación, pruebas automatizadas | Cumplido |
| Seguridad evaluada | Revisión propia, sin auditoría externa |
