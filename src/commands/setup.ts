/** Prepara el equipo: navegador, carpeta privada, clave local, y muestra cómo conectar cada cliente. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createCore } from "../app.ts";
import { CLI, PACKAGE_NAME, SERVER_VERSION } from "../config/constants.ts";
import { loadConfig } from "../config/env.ts";
import { toAppError } from "../utils/errors.ts";
import { silentLogger } from "../utils/logger.ts";

const ok = (m: string) => console.log(`✓ ${m}`);
try {
  const config = loadConfig();
  ok(process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}`);

  const { chromium } = await import("playwright");
  if (!existsSync(chromium.executablePath())) {
    console.log("Descargando el navegador para iniciar sesión (solo la primera vez)…");
    const playwrightCli = join(dirname(createRequire(import.meta.url).resolve("playwright/package.json")), "cli.js");
    // stdout a stderr: nada de esto es del protocolo, pero así la salida de setup queda limpia para copiar.
    const run = spawnSync(process.execPath, [playwrightCli, "install", "chromium"], { stdio: "inherit" });
    if (run.status !== 0) throw new Error("playwright install");
  }
  ok("Navegador instalado");

  const core = await createCore(config, silentLogger);
  ok(core.vault.backend === "keychain" ? "Clave local protegida en el llavero del sistema" : "Clave local guardada en un archivo privado");
  core.db.close();
  ok(`Carpeta privada: ${config.profileDir}`);

  const pkg = `${PACKAGE_NAME}@${SERVER_VERSION}`;
  console.log(`
Siguiente paso: ${CLI} auth   (abre Zajuna para que inicies sesión)

Después conecta tu asistente:

  Claude Code
    claude mcp add --scope user sena-zajuna -- npx -y ${pkg}

  Hermes Agent
    hermes mcp add sena-zajuna --command npx --args -y ${pkg}

  Claude Desktop y otros clientes (archivo de configuración JSON)
${JSON.stringify({ mcpServers: { "sena-zajuna": { command: "npx", args: ["-y", pkg] } } }, null, 2).replace(/^/gm, "    ")}
`);
} catch (e) {
  const err = toAppError(e);
  console.error(`✗ ${err.code === "INTERNAL" ? "No se pudo completar la instalación. Revisa tu conexión a internet e inténtalo de nuevo." : err.message}`);
  if (err.detail) console.error(`  Detalle: ${err.detail}`);
  process.exitCode = 1;
}
