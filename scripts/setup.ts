/** Prepara el equipo: navegador, carpeta privada, clave local, y muestra cómo conectar cada cliente. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createCore } from "../src/app.ts";
import { loadConfig } from "../src/config/env.ts";
import { toAppError } from "../src/utils/errors.ts";
import { silentLogger } from "../src/utils/logger.ts";

const ok = (m: string) => console.log(`✓ ${m}`);
try {
  const config = loadConfig();
  ok(`Bun ${process.versions.bun}`);

  const { chromium } = await import("playwright");
  if (!existsSync(chromium.executablePath())) {
    console.log("Descargando el navegador para iniciar sesión (solo la primera vez)…");
    const run = Bun.spawnSync([process.execPath, "x", "playwright", "install", "chromium"], { stdout: "inherit", stderr: "inherit" });
    if (run.exitCode !== 0) throw new Error("playwright install");
  }
  ok("Navegador instalado");

  const core = await createCore(config, silentLogger);
  ok(core.vault.backend === "keychain" ? "Clave local protegida en el llavero del sistema" : "Clave local guardada en un archivo privado");
  core.db.close();
  ok(`Carpeta privada: ${config.profileDir}`);

  const entry = resolve(import.meta.dir, "../src/index.ts");
  const bun = process.execPath;
  const q = (s: string) => `"${s}"`;
  console.log(`
Siguiente paso: bun run auth   (abre Zajuna para que inicies sesión)

Después conecta tu asistente:

  Claude Code
    claude mcp add --scope user sena-zajuna -- ${q(bun)} run ${q(entry)}

  Hermes Agent
    hermes mcp add sena-zajuna --command ${q(bun)} --args run ${q(entry)}

  Claude Desktop y otros clientes (archivo de configuración JSON)
${JSON.stringify({ mcpServers: { "sena-zajuna": { command: bun, args: ["run", entry] } } }, null, 2).replace(/^/gm, "    ")}
`);
} catch (e) {
  const err = toAppError(e);
  console.error(`✗ ${err.code === "INTERNAL" ? "No se pudo completar la instalación. Revisa tu conexión a internet e inténtalo de nuevo." : err.message}`);
  if (err.detail) console.error(`  Detalle: ${err.detail}`);
  process.exitCode = 1;
}
