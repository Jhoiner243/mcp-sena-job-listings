#!/usr/bin/env node
import { PACKAGE_NAME, SERVER_VERSION } from "./config/constants.ts";
import { silenceSqliteExperimentalWarning } from "./utils/warnings.ts";

silenceSqliteExperimentalWarning();

const HELP = `SENA MCP ${SERVER_VERSION}: servidor MCP local y de solo lectura para Zajuna (no oficial).

Uso: ${PACKAGE_NAME.split("/")[1]} [comando]

  (sin comando)  inicia el servidor MCP por STDIO (lo que ejecuta tu asistente)
  setup          instala el navegador, prepara la carpeta privada y muestra cómo conectar tu asistente
  auth           abre Zajuna para que inicies sesión
  doctor         comprueba que todo funciona (--detalle para más información)
  install        configura SENA MCP en tus asistentes (Claude Desktop, Claude Code, Cursor,
                 ChatGPT/Codex, VS Code, Gemini CLI, Hermes). Opciones: --list, --client a,b,
                 --all, --dry-run, --yes
  uninstall      lo quita de los asistentes elegidos (mismas opciones)
  --version      muestra la versión
  --help         muestra esta ayuda

Variables: SENA_PROFILE (perfil por estudiante), SENA_DATA_DIR, SENA_LOG_LEVEL, SENA_KEY_STORE.`;

const commands: Record<string, () => Promise<unknown>> = {
  serve: () => import("./commands/serve.ts"),
  setup: () => import("./commands/setup.ts"),
  auth: () => import("./commands/auth.ts"),
  doctor: () => import("./commands/doctor.ts"),
  install: async () => (await import("./commands/install.ts")).default(process.argv.slice(2)),
  uninstall: async () => (await import("./commands/install.ts")).default(process.argv.slice(2)),
};

const arg = process.argv[2];
if (arg === "--version" || arg === "-v") console.log(SERVER_VERSION);
else if (arg === "--help" || arg === "-h" || arg === "help") console.log(HELP);
else if (arg === undefined) await commands.serve!();
else if (Object.hasOwn(commands, arg) && arg !== "serve") await commands[arg]!();
else {
  // stdout es del protocolo MCP: un argumento desconocido nunca debe arrancar el servidor ni escribir ahí.
  console.error(`Comando desconocido: «${arg}».\n\n${HELP}`);
  process.exitCode = 1;
}
