# Instalación

Probado en macOS. Los pasos de Windows y Linux siguen la documentación de Bun y Playwright, pero **aún no se han probado** con este proyecto.

## 1. Instala Bun

**macOS y Linux** (Terminal):

```bash
curl -fsSL https://bun.sh/install | bash
```

**Windows** (PowerShell):

```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

Cierra y vuelve a abrir la terminal. `bun --version` debe mostrar 1.4 o superior.

## 2. Prepara el proyecto

Descarga el proyecto, abre una terminal en su carpeta y ejecuta:

```bash
bun install
bun run setup
```

`setup` instala el navegador para iniciar sesión, crea tu carpeta privada y **muestra el comando exacto para cada asistente**, con las rutas de tu equipo.

En Linux, si el navegador no abre, instala sus dependencias con `bunx playwright install-deps chromium`. Si no tienes un llavero compatible, la clave se guarda en un archivo privado.

## 3. Entra a Zajuna

```bash
bun run auth
```

Se abre una ventana de Zajuna. Inicia sesión como siempre; la ventana se cierra sola al terminar.

## 4. Conecta tu asistente

Copia las rutas que mostró `setup`.

**Claude Code**

```bash
claude mcp add --scope user sena-zajuna -- "/ruta/a/bun" run "/ruta/a/sena-mcp/src/index.ts"
```

**Hermes Agent**

```bash
hermes mcp add sena-zajuna --command "/ruta/a/bun" --args run "/ruta/a/sena-mcp/src/index.ts"
hermes mcp test sena-zajuna
```

**Claude Desktop y otros clientes STDIO.** Añade esto al archivo de configuración y reinicia la aplicación. En Claude Desktop se abre desde Configuración → Desarrollador → Editar configuración.

```json
{
  "mcpServers": {
    "sena-zajuna": {
      "command": "/ruta/a/bun",
      "args": ["run", "/ruta/a/sena-mcp/src/index.ts"]
    }
  }
}
```

En Windows, escribe las rutas con doble barra: `C:\\Users\\tu-usuario\\...`.

## 5. Pregunta

«¿Qué tengo pendiente en Zajuna y qué hago primero?»

## Varios estudiantes en un equipo

Lo más seguro es que cada quien use su propio usuario del sistema. Si comparten uno, cada estudiante necesita su perfil:

```bash
SENA_PROFILE=ana bun run auth
```

En Windows (PowerShell): `$env:SENA_PROFILE="ana"; bun run auth`. En la configuración del cliente añade `"env": { "SENA_PROFILE": "ana" }`.

Las demás opciones están en [`.env.example`](../.env.example).

## Desinstalar

Quita el servidor de tu asistente, borra la carpeta del proyecto y elimina `~/.sena-mcp`.
