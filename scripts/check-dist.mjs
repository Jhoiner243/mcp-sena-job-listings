// Comprueba el paquete compilado con Node (no con Bun), que es lo que ejecutará quien lo instale con npx.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const cli = new URL("../dist/cli.js", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "sena-dist-"));
const env = { ...process.env, SENA_DATA_DIR: dir, SENA_KEY_STORE: "file", SENA_LOG_LEVEL: "silent" };
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8" });
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed++; };

try {
  check("la versión coincide con package.json", run("--version").stdout.trim() === pkg.version);
  check("la cabecera es node", readFileSync(cli, "utf8").startsWith("#!/usr/bin/env node"));
  const bad = run("nada");
  check("un comando desconocido falla sin escribir en stdout", bad.status === 1 && bad.stdout === "");
  const doctor = run("doctor");
  check("doctor funciona con Node", /Diagnóstico/.test(doctor.stdout), doctor.stderr);
  check("sin el aviso experimental de SQLite", !/ExperimentalWarning/.test(doctor.stderr), doctor.stderr.slice(0, 200));

  // Un «navegador» falso que existe: setup debe aceptarlo y no descargar nada.
  const fakeBrowser = join(dir, "navegador");
  writeFileSync(fakeBrowser, "");
  const setup = spawnSync(process.execPath, [cli, "setup"], { env: { ...env, SENA_BROWSER: fakeBrowser }, encoding: "utf8", timeout: 30000 });
  check("setup usa el navegador indicado sin descargar", setup.status === 0 && setup.stdout.includes(`Navegador para iniciar sesión: ${fakeBrowser}`) && !/Descargando/.test(setup.stdout), setup.stdout + setup.stderr);
  check("setup imprime la configuración con la versión fija", setup.stdout.includes(`${pkg.name}@${pkg.version}`));

  // Handshake MCP real por STDIO: stdout debe contener solo JSON-RPC.
  const send = (child, m) => child.stdin.write(`${JSON.stringify(m)}\n`);
  const child = spawn(process.execPath, [cli], { env, stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  send(child, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "0" } } });
  send(child, { jsonrpc: "2.0", method: "notifications/initialized" });
  send(child, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  const deadline = Date.now() + 20000;
  while (!out.includes('"id":2') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  child.kill();
  const lines = out.split("\n").filter(Boolean);
  let parsed = [];
  try { parsed = lines.map((l) => JSON.parse(l)); } catch { /* se informa abajo */ }
  check("stdout solo contiene JSON-RPC", parsed.length >= 2 && parsed.length === lines.length, out.slice(0, 200));
  check("lista 28 herramientas", parsed.find((m) => m.id === 2)?.result?.tools?.length === 28);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
