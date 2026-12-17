# Auditoría inicial

Fecha: 17 de diciembre de 2026.

## Resultado

El encargo describía un starter con `src/index.ts`, `auth.ts`, `browser.ts`, `config.ts` y `zajuna.ts`. **No existía.** El repositorio tenía un solo commit con un `README.md` de una línea. Tampoco apareció en las carpetas de proyectos, Descargas, Escritorio ni Documentos del equipo.

Por eso no hay código previo que evaluar, reutilizar ni migrar. La persona propietaria decidió construir el proyecto desde cero.

## Comprobaciones del entorno

| Elemento | Resultado | Decisión |
|---|---|---|
| Bun 1.4.5 | `node:sqlite`, `bun:sqlite` y `Bun.secrets` disponibles | `node:sqlite`: también funciona en Node, donde corre Vitest |
| SDK MCP 1.32.2 | Acepta Zod 3.25 o 4 | Zod 4 |
| Playwright 1.66.0 | Instala Chromium propio | Solo para iniciar sesión |

## Riesgos previstos y respuesta

| Riesgo | Respuesta |
|---|---|
| Un `console.log` rompe STDIO | Logs a stderr y `console.log` redirigido; lo cubre una prueba |
| Sesión guardada en claro | AES-256-GCM con clave en el llavero |
| Dos estudiantes mezclan datos | Una base de datos y una clave por perfil, ligadas a una cuenta |
| Cambio de interfaz interpretado como «sin pendientes» | Los parsers fallan con `PARSER_DRIFT` |
| Varias consultas a la vez | Sincronización única compartida, cola y límite de ritmo |

## Cambios frente a la estructura propuesta

- `database/schema.sql` pasó a `migrations.ts`: las migraciones se aplican en orden y sin leer archivos en tiempo de ejecución.
- `network-inspector.ts` es `scripts/inspect-zajuna.ts`: es una herramienta de desarrollo, no parte del servidor.
- `task-repository.ts` es `services/task-service.ts`: las tareas se calculan, no se guardan.
- Los servicios de cursos, actividades, entregas y fechas se unieron en `task-service` y `synchronization-service`; separados solo habrían delegado.
- Se añadieron `document-service.ts` y `tools/documents.ts`: las instrucciones completas están en PDF oficiales.
- PostgreSQL no se incluye: pertenece a la modalidad centralizada, que solo está diseñada.
