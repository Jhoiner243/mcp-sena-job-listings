# Instalación

Probado en macOS. Los pasos de Windows y Linux siguen la documentación de Node y Playwright, pero **aún no se han probado** con este proyecto.

## 1. Instala Node.js

Descarga la versión LTS desde [nodejs.org](https://nodejs.org) (22.13 o superior) e instálala. En una terminal nueva, `node --version` debe mostrar 22.13 o superior. Bun 1.4 o superior también sirve: usa `bunx` donde aquí dice `npx`.

## 2. Prepara el equipo

```bash
npx -y @jhoiner243/sena-mcp@0.1.2 setup
```

`setup` crea tu carpeta privada y **muestra el comando exacto para cada asistente**. Para iniciar sesión usa el Chrome, Edge o Brave que ya tengas (se abre con un perfil vacío y temporal: no toca tus contraseñas ni tus cookies). Solo si no encuentra ninguno descarga un Chromium (unos 170 MB). Para elegir uno concreto, define `SENA_BROWSER` con la ruta completa del navegador, o con `bundled` para forzar el descargado.

La versión va fija a propósito: el programa guarda tu sesión de Zajuna y no debe actualizarse sin que lo decidas.

En Linux, si el navegador descargado no abre, instala sus dependencias con `npx playwright-core install-deps chromium`. La clave que cifra tus datos se guarda en el llavero del sistema; si no hay uno disponible, en un archivo privado (permisos 0600).

## 3. Entra a Zajuna

```bash
npx -y @jhoiner243/sena-mcp@0.1.2 auth
```

Se abre una ventana de Zajuna. Inicia sesión como siempre; la ventana se cierra sola al terminar.

## 4. Conecta tu asistente

`setup` ya te lo preguntó. Para hacerlo en otro momento:

```bash
npx -y @jhoiner243/sena-mcp@0.1.2 install
```

Te muestra los asistentes que encontró y eliges con números:

| Asistente | Qué modifica |
|---|---|
| Claude Desktop | `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`; Windows: `%APPDATA%\Claude\`) |
| Claude Code | usa `claude mcp add-json --scope user` |
| Cursor | `~/.cursor/mcp.json` |
| ChatGPT (app de escritorio) y Codex | `~/.codex/config.toml` (lo comparten la app de ChatGPT, Codex CLI y su extensión) |
| VS Code (GitHub Copilot) | usa `code --add-mcp` |
| Gemini CLI | `~/.gemini/settings.json` |
| Hermes Agent | usa `hermes mcp add` |

- **Seguro:** antes de modificar un archivo guarda una copia (`….bak-sena-<fecha>`), y solo toca la entrada `sena-zajuna`. Si el archivo tiene comentarios o no es JSON válido, no lo modifica y te avisa.
- **Instalaciones viejas:** si encuentra otra entrada de este mismo programa (por ejemplo una antigua que apuntaba a `src/index.ts`), te pregunta si la reemplaza.
- **Apps de escritorio:** escribe la ruta completa de Bun o de `npx` y fija `PATH`, porque las apps abiertas desde el Dock o el menú no ven el PATH de tu terminal. Si tienes Bun lo prefiere: arranca más rápido y no provoca avisos del llavero.
- **Sin preguntas** (para scripts): `install --list`, `install --client claude-desktop,cursor`, `install --all --yes`, `install --dry-run`. Para quitarlo: `uninstall --client …`.
- **ChatGPT en la web** no puede usar servidores locales; solo la app de escritorio.
- **Windsurf** no está incluido: no pude confirmar su formato actual. Puedes añadirlo a mano con el JSON de abajo.

Configuración manual para cualquier otro cliente STDIO:

```json
{
  "mcpServers": {
    "sena-zajuna": {
      "command": "npx",
      "args": ["-y", "@jhoiner243/sena-mcp@0.1.2"]
    }
  }
}
```

En Windows, si el cliente no encuentra `npx`, usa `"command": "npx.cmd"`.

## 5. Pregunta

«¿Qué tengo pendiente en Zajuna y qué hago primero?»

## Varios estudiantes en un equipo

Lo más seguro es que cada quien use su propio usuario del sistema. Si comparten uno, cada estudiante necesita su perfil:

```bash
SENA_PROFILE=ana npx -y @jhoiner243/sena-mcp@0.1.2 auth
```

En Windows (PowerShell): `$env:SENA_PROFILE="ana"; npx -y @jhoiner243/sena-mcp@0.1.2 auth`. En la configuración del cliente añade `"env": { "SENA_PROFILE": "ana" }`.

Las demás opciones están en [`.env.example`](../.env.example).

## Desinstalar

Quita el servidor de tu asistente y elimina `~/.sena-mcp`. Borra también la entrada «sena-mcp» de tu llavero o gestor de contraseñas.
