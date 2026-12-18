# SENA MCP

Conecta tu cuenta de **Zajuna** con un asistente de IA (Claude Code, Claude Desktop, Hermes Agent u otro cliente MCP) y pregúntale por tus entregas:

- ¿Qué tengo pendiente y qué debo hacer primero?
- ¿Qué pide la evidencia GA4-220501095-AA2-EV02?
- ¿Qué entregué y todavía no tiene nota?
- Hazme un plan para esta semana con dos horas al día.

Funciona en tu equipo, **solo lee** (no entrega trabajos, no responde evaluaciones, no publica en foros) y nunca ve tu contraseña: la escribes tú en la ventana de Zajuna.

> Proyecto independiente. No es un producto oficial del SENA ni cuenta con su aval. Lee [Antes de usarlo](#antes-de-usarlo).

## Instalación rápida

Necesitas [Node.js](https://nodejs.org) 22.13 o superior (también funciona con [Bun](https://bun.sh) 1.4 o superior). No hay que descargar el proyecto:

```bash
npx -y @jhoiner243/sena-mcp@0.1.2 setup    # prepara todo y te pregunta en qué asistentes instalarlo
npx -y @jhoiner243/sena-mcp@0.1.2 auth     # abre Zajuna para que inicies sesión
npx -y @jhoiner243/sena-mcp@0.1.2 doctor   # comprueba que todo funciona
```

Se fija la versión a propósito: este programa guarda tu sesión de Zajuna, así que no se actualiza solo. Para actualizar, cambia el número de versión después de leer las novedades.

`setup` te deja elegir dónde instalarlo: **Claude Desktop, Claude Code, Cursor, ChatGPT (app de escritorio) y Codex, VS Code, Gemini CLI o Hermes**. También puedes hacerlo después con `npx -y @jhoiner243/sena-mcp@0.1.2 install`. Hace copia de seguridad de cada archivo antes de tocarlo y no modifica nada más.

Guía paso a paso para macOS, Windows y Linux: [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Cómo interpreta tus entregas

| Estado | Significa |
|---|---|
| `not_submitted` | Zajuna confirma que no hay entrega |
| `draft` | Hay un borrador sin enviar |
| `submitted` | Entregada, sin calificación visible |
| `graded` | Tiene calificación |
| `reopened` | Se permite un nuevo intento |
| `overdue` | No se entregó y pasó la fecha. Quizá aún se reciba: lo decide tu instructor |
| `unknown` | No se pudo confirmar. **No** se cuenta como pendiente |

Las tareas de fases que Zajuna todavía no te muestra se cuentan aparte, no como pendientes.

## Antes de usarlo

- **Tu asistente recibe tus datos.** Lo que consultes (cursos, notas, comentarios) se envía al proveedor de IA que uses.
- **La sesión de Zajuna dura unos 30 minutos sin uso.** Después puedes seguir consultando lo guardado, pero para actualizar debes entrar de nuevo.
- **Abrir el detalle de una actividad cuenta como una visita tuya** en Zajuna.
- **Autorización.** Zajuna no ofrece una API a los aprendices. El conector usa las mismas consultas internas que su página web. No encontramos una autorización ni una prohibición expresa del SENA; conviene pedirla por escrito antes de distribuirlo.

## Desarrollo

Requiere [Bun](https://bun.sh) 1.4 o superior para compilar y probar.

```bash
bun install
bun run dev          # servidor MCP por STDIO
bun run typecheck
bun run test         # pruebas con un Moodle simulado
bun run build        # genera dist/cli.js (lo que se publica en npm)
bun run test:dist    # prueba dist/ con Node: versión, STDIO limpio y 28 herramientas
bun run tests/e2e/real-account.ts   # prueba con tu propia cuenta (requiere sesión activa)
bun run docs:tools   # regenera docs/MCP_TOOLS.md
```

Licencia [MIT](LICENSE).

## Documentación

[Instalación](docs/INSTALLATION.md) · [Herramientas](docs/MCP_TOOLS.md) · [Problemas comunes](docs/TROUBLESHOOTING.md) · [Seguridad y privacidad](docs/SECURITY.md) · [Arquitectura](docs/ARCHITECTURE.md) · [Investigación de Zajuna](docs/ZAJUNA_API_RESEARCH.md) · [Informe de pruebas](docs/TEST_REPORT.md) · [Auditoría inicial](docs/ARCHITECTURE_AUDIT.md)
