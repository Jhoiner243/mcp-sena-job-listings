# Instalación

Probado en macOS. Los pasos de Windows y Linux siguen la documentación de Node y Playwright, pero **aún no se han probado** con este proyecto.

## 1. Instala Node.js

Descarga la versión LTS desde [nodejs.org](https://nodejs.org) (22.13 o superior) e instálala. En una terminal nueva, `node --version` debe mostrar 22.13 o superior. Bun 1.4 o superior también sirve: usa `bunx` donde aquí dice `npx`.

## 2. Prepara el equipo

```bash
npx -y @jhoiner243/sena-mcp@0.1.0 setup
```

`setup` instala el navegador para iniciar sesión, crea tu carpeta privada y **muestra el comando exacto para cada asistente**.

La versión va fija a propósito: el programa guarda tu sesión de Zajuna y no debe actualizarse sin que lo decidas.

En Linux, si el navegador no abre, instala sus dependencias con `npx playwright install-deps chromium`. Con Node la clave local se guarda en un archivo privado (permisos 0600); el llavero del sistema solo se usa con Bun.

## 3. Entra a Zajuna

```bash
npx -y @jhoiner243/sena-mcp@0.1.0 auth
```

Se abre una ventana de Zajuna. Inicia sesión como siempre; la ventana se cierra sola al terminar.

## 4. Conecta tu asistente

Copia lo que mostró `setup`.

**Claude Code**

```bash
claude mcp add --scope user sena-zajuna -- npx -y @jhoiner243/sena-mcp@0.1.0
```

**Hermes Agent**

```bash
hermes mcp add sena-zajuna --command npx --args -y @jhoiner243/sena-mcp@0.1.0
hermes mcp test sena-zajuna
```

**Claude Desktop y otros clientes STDIO.** Añade esto al archivo de configuración y reinicia la aplicación. En Claude Desktop se abre desde Configuración → Desarrollador → Editar configuración.

```json
{
  "mcpServers": {
    "sena-zajuna": {
      "command": "npx",
      "args": ["-y", "@jhoiner243/sena-mcp@0.1.0"]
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
SENA_PROFILE=ana npx -y @jhoiner243/sena-mcp@0.1.0 auth
```

En Windows (PowerShell): `$env:SENA_PROFILE="ana"; npx -y @jhoiner243/sena-mcp@0.1.0 auth`. En la configuración del cliente añade `"env": { "SENA_PROFILE": "ana" }`.

Las demás opciones están en [`.env.example`](../.env.example).

## Desinstalar

Quita el servidor de tu asistente y elimina `~/.sena-mcp`. Si usaste el llavero (Bun), borra también la entrada «sena-mcp» de tu gestor de contraseñas.
