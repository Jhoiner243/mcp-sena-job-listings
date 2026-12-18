/**
 * Instalación automática en clientes MCP. Solo escribe la entrada «sena-zajuna» (y, si se pide, retira entradas
 * antiguas de este mismo programa); conserva todo lo demás, hace copia de seguridad antes de tocar un archivo y
 * nunca reescribe uno que no sabe leer.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { PACKAGE_NAME, SERVER_NAME, SERVER_VERSION } from "../config/constants.ts";

export interface LaunchSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface InstallEnv {
  home: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  /** Ejecuta un comando externo (claude, hermes). Inyectable para pruebas. */
  run: (cmd: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
  /** ¿Existe este programa en el PATH? */
  which: (cmd: string) => boolean;
  now: () => Date;
  /** Carpetas donde macOS guarda las aplicaciones. */
  appDirs: string[];
}

export type Outcome =
  | { status: "installed" | "updated" | "removed" | "unchanged" | "absent"; detail: string; legacyRemoved: string[]; backup?: string }
  | { status: "error"; detail: string };

export interface Client {
  id: string;
  name: string;
  /** Qué hacer después para que el cliente cargue el servidor. */
  restartHint: string;
  detect(e: InstallEnv): boolean;
  /** Ruta del archivo que se edita, si aplica (para mostrarla antes de tocarlo). */
  configPath?(e: InstallEnv): string;
  install(e: InstallEnv, spec: LaunchSpec, opts: { dryRun: boolean; removeLegacy: boolean }): Outcome;
  uninstall(e: InstallEnv, opts: { dryRun: boolean }): Outcome;
  /** Entradas de este programa con otro nombre (instalaciones viejas, p. ej. apuntando a src/index.ts). */
  legacy?(e: InstallEnv): string[];
}

export const PACKAGE_SPEC = `${PACKAGE_NAME}@${SERVER_VERSION}`;

export function defaultInstallEnv(): InstallEnv {
  const isWin = process.platform === "win32";
  return {
    home: homedir(),
    platform: process.platform,
    env: process.env,
    run: (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: "utf8", shell: isWin, timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
      return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? String(r.error ?? "") };
    },
    which: (cmd) => spawnSync(isWin ? "where" : "which", [cmd], { stdio: "ignore", shell: isWin }).status === 0,
    now: () => new Date(),
    appDirs: ["/Applications", join(homedir(), "Applications")],
  };
}

/**
 * Cómo arrancar el servidor desde una app de escritorio. Las apps abiertas desde el Dock o el menú no heredan el PATH
 * de la terminal (nvm, Homebrew, Bun…), así que se usa la ruta absoluta del runtime actual y se fija PATH.
 */
/** Bun instalado en las rutas habituales (instalador oficial o Homebrew), aunque este comando se ejecute con Node. */
export function findBun(e: Pick<InstallEnv, "platform" | "env" | "home">): string | undefined {
  if (process.versions.bun) return process.execPath;
  const exe = e.platform === "win32" ? "bun.exe" : "bun";
  const dirs = [e.env.BUN_INSTALL ? join(e.env.BUN_INSTALL, "bin") : undefined, join(e.home, ".bun", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  return dirs.filter((d): d is string => Boolean(d)).map((d) => join(d, exe)).find((p) => existsSync(p));
}

/**
 * Se prefiere Bun si está instalado: arranca más rápido y, si el perfil se creó con Bun, macOS no pide permiso
 * para leer la clave del llavero en cada inicio (sí lo pide a Node, porque no fue quien la creó).
 */
export function launchSpec(e: Pick<InstallEnv, "platform" | "env">, execPath = process.execPath, bunPath?: string): LaunchSpec {
  const isBun = Boolean(bunPath);
  if (bunPath) execPath = bunPath;
  const env: Record<string, string> = {};
  const profile = e.env.SENA_PROFILE;
  if (profile && profile !== "default") env.SENA_PROFILE = profile;
  const runtimeDir = dirname(execPath);
  if (e.platform !== "win32") {
    const system = e.platform === "darwin" ? ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] : ["/usr/local/bin", "/usr/bin", "/bin"];
    env.PATH = [runtimeDir, ...system.filter((d) => d !== runtimeDir)].join(delimiter);
  }
  if (isBun) return { command: execPath, args: ["x", "--bun", PACKAGE_SPEC], env };
  const npx = join(runtimeDir, e.platform === "win32" ? "npx.cmd" : "npx");
  return { command: existsSync(npx) ? npx : e.platform === "win32" ? "npx.cmd" : "npx", args: ["-y", PACKAGE_SPEC], env };
}

const isOurs = (value: unknown): boolean => /sena-mcp|mcp-sena|@jhoiner243\/sena/i.test(JSON.stringify(value ?? ""));

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");

/** Escribe con copia de seguridad previa y reemplazo atómico. */
function writeWithBackup(file: string, content: string, e: InstallEnv): string | undefined {
  mkdirSync(dirname(file), { recursive: true });
  let backup: string | undefined;
  if (existsSync(file)) {
    backup = `${file}.bak-sena-${stamp(e.now())}`;
    copyFileSync(file, backup);
  }
  const tmp = `${file}.tmp-sena`;
  writeFileSync(tmp, content, { mode: 0o600 });
  renameSync(tmp, file);
  return backup;
}

// ---------- Clientes con archivo JSON ----------

interface JsonClientDef {
  id: string;
  name: string;
  restartHint: string;
  key: "mcpServers" | "servers";
  path(e: InstallEnv): string;
  detect(e: InstallEnv): boolean;
  entry(spec: LaunchSpec): Record<string, unknown>;
}

function readJson(file: string): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (!existsSync(file)) return { ok: true, data: {} };
  const raw = readFileSync(file, "utf8");
  if (raw.trim() === "") return { ok: true, data: {} };
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "no contiene un objeto JSON" };
    return { ok: true, data };
  } catch {
    // Puede tener comentarios (JSONC). Reescribirlo los borraría: mejor no tocarlo.
    return { ok: false, error: "no es JSON estándar (¿tiene comentarios?)" };
  }
}

function jsonClient(def: JsonClientDef): Client {
  const servers = (data: Record<string, unknown>) => (data[def.key] && typeof data[def.key] === "object" ? data[def.key] as Record<string, unknown> : {});
  return {
    id: def.id,
    name: def.name,
    restartHint: def.restartHint,
    detect: def.detect,
    configPath: def.path,
    legacy(e) {
      const r = readJson(def.path(e));
      if (!r.ok) return [];
      return Object.entries(servers(r.data)).filter(([n, v]) => n !== SERVER_NAME && isOurs(v)).map(([n]) => n);
    },
    install(e, spec, { dryRun, removeLegacy }) {
      const file = def.path(e);
      const r = readJson(file);
      if (!r.ok) return { status: "error", detail: `No se modificó ${file}: ${r.error}. Añade la entrada a mano (ver docs/INSTALLATION.md).` };
      const current = servers(r.data);
      const next: Record<string, unknown> = { ...current };
      const legacyRemoved = removeLegacy ? Object.keys(current).filter((n) => n !== SERVER_NAME && isOurs(current[n])) : [];
      for (const n of legacyRemoved) delete next[n];
      const entry = def.entry(spec);
      const before = JSON.stringify(current[SERVER_NAME]);
      next[SERVER_NAME] = entry;
      if (before === JSON.stringify(entry) && legacyRemoved.length === 0) return { status: "unchanged", detail: file, legacyRemoved };
      const status = current[SERVER_NAME] ? "updated" : "installed";
      if (dryRun) return { status, detail: file, legacyRemoved };
      const backup = writeWithBackup(file, `${JSON.stringify({ ...r.data, [def.key]: next }, null, 2)}\n`, e);
      return { status, detail: file, legacyRemoved, backup };
    },
    uninstall(e, { dryRun }) {
      const file = def.path(e);
      const r = readJson(file);
      if (!r.ok) return { status: "error", detail: `No se modificó ${file}: ${r.error}.` };
      const current = servers(r.data);
      if (!(SERVER_NAME in current)) return { status: "absent", detail: file, legacyRemoved: [] };
      if (dryRun) return { status: "removed", detail: file, legacyRemoved: [] };
      const { [SERVER_NAME]: _, ...rest } = current;
      const backup = writeWithBackup(file, `${JSON.stringify({ ...r.data, [def.key]: rest }, null, 2)}\n`, e);
      return { status: "removed", detail: file, legacyRemoved: [], backup };
    },
  };
}

const appData = (e: InstallEnv) => e.env.APPDATA ?? join(e.home, "AppData", "Roaming");
const macSupport = (e: InstallEnv) => join(e.home, "Library", "Application Support");
const linuxConfig = (e: InstallEnv) => e.env.XDG_CONFIG_HOME ?? join(e.home, ".config");
const hasMacApp = (e: InstallEnv, app: string) => e.platform === "darwin" && e.appDirs.some((d) => existsSync(join(d, app)));
const stdioEntry = (spec: LaunchSpec) => ({ command: spec.command, args: spec.args, ...(Object.keys(spec.env).length ? { env: spec.env } : {}) });

const claudeDesktopDir = (e: InstallEnv) =>
  e.platform === "darwin" ? join(macSupport(e), "Claude") : e.platform === "win32" ? join(appData(e), "Claude") : join(linuxConfig(e), "Claude");


// ---------- Codex / ChatGPT (TOML) ----------

const tomlString = (s: string) => JSON.stringify(s); // Las cadenas JSON son cadenas básicas TOML válidas.
const tomlKey = (k: string) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlString(k));

/** Quita las tablas [mcp_servers.<name>] y [mcp_servers.<name>.*] de un config.toml, sin tocar lo demás. */
export function removeTomlServer(toml: string, name: string): { text: string; found: boolean } {
  const header = /^\s*\[\s*mcp_servers\.("?)([^\]".]+)\1(\.[^\]]*)?\s*\]\s*(#.*)?$/;
  const out: string[] = [];
  let skipping = false;
  let found = false;
  for (const line of toml.split("\n")) {
    if (/^\s*\[/.test(line)) {
      const m = header.exec(line);
      skipping = Boolean(m && m[2] === name);
      if (skipping) found = true;
    }
    if (!skipping) out.push(line);
  }
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n"), found };
}

export function tomlServerBlock(name: string, spec: LaunchSpec): string {
  const lines = [`[mcp_servers.${tomlKey(name)}]`, `command = ${tomlString(spec.command)}`, `args = [${spec.args.map(tomlString).join(", ")}]`];
  if (Object.keys(spec.env).length) {
    lines.push("", `[mcp_servers.${tomlKey(name)}.env]`, ...Object.entries(spec.env).map(([k, v]) => `${tomlKey(k)} = ${tomlString(v)}`));
  }
  return lines.join("\n");
}

/** Nombres de servidores de este programa definidos en un config.toml con otro nombre. */
function tomlLegacy(toml: string): string[] {
  const names = new Set<string>();
  let current: string | null = null;
  for (const line of toml.split("\n")) {
    const m = /^\s*\[\s*mcp_servers\.("?)([^\]".]+)\1(\.[^\]]*)?\s*\]/.exec(line);
    if (m) current = m[2]!;
    else if (/^\s*\[/.test(line)) current = null;
    else if (current && current !== SERVER_NAME && isOurs(line)) names.add(current);
  }
  return [...names];
}

const codexClient: Client = {
  id: "codex",
  name: "ChatGPT (app de escritorio) y Codex",
  restartHint: "Reinicia ChatGPT (o en Configuración → Servidores MCP pulsa «Reiniciar»).",
  configPath: (e) => join(e.env.CODEX_HOME ?? join(e.home, ".codex"), "config.toml"),
  detect: (e) => existsSync(join(e.env.CODEX_HOME ?? join(e.home, ".codex"))) || e.which("codex") || hasMacApp(e, "ChatGPT.app"),
  legacy(e) {
    const file = codexClient.configPath!(e);
    return existsSync(file) ? tomlLegacy(readFileSync(file, "utf8")) : [];
  },
  install(e, spec, { dryRun, removeLegacy }) {
    const file = codexClient.configPath!(e);
    const original = existsSync(file) ? readFileSync(file, "utf8") : "";
    const legacyRemoved = removeLegacy ? tomlLegacy(original) : [];
    let text = original;
    for (const n of legacyRemoved) text = removeTomlServer(text, n).text;
    const { text: without, found } = removeTomlServer(text, SERVER_NAME);
    const next = `${without.trimEnd()}${without.trim() ? "\n\n" : ""}${tomlServerBlock(SERVER_NAME, spec)}\n`;
    if (next === original) return { status: "unchanged", detail: file, legacyRemoved };
    const status = found ? "updated" : "installed";
    if (dryRun) return { status, detail: file, legacyRemoved };
    return { status, detail: file, legacyRemoved, backup: writeWithBackup(file, next, e) };
  },
  uninstall(e, { dryRun }) {
    const file = codexClient.configPath!(e);
    if (!existsSync(file)) return { status: "absent", detail: file, legacyRemoved: [] };
    const { text, found } = removeTomlServer(readFileSync(file, "utf8"), SERVER_NAME);
    if (!found) return { status: "absent", detail: file, legacyRemoved: [] };
    if (dryRun) return { status: "removed", detail: file, legacyRemoved: [] };
    return { status: "removed", detail: file, legacyRemoved: [], backup: writeWithBackup(file, `${text.trimEnd()}\n`, e) };
  },
};

// ---------- Clientes con su propia línea de comandos ----------

const claudeCodeClient: Client = {
  id: "claude-code",
  name: "Claude Code",
  restartHint: "Abre una sesión nueva de Claude Code y comprueba con /mcp.",
  detect: (e) => e.which("claude"),
  install(e, spec, { dryRun }) {
    const json = JSON.stringify({ type: "stdio", ...stdioEntry(spec) });
    const had = e.run("claude", ["mcp", "get", SERVER_NAME]).status === 0;
    if (dryRun) return { status: had ? "updated" : "installed", detail: "claude mcp add-json --scope user", legacyRemoved: [] };
    if (had) e.run("claude", ["mcp", "remove", "--scope", "user", SERVER_NAME]);
    const r = e.run("claude", ["mcp", "add-json", "--scope", "user", SERVER_NAME, json]);
    if (r.status !== 0) return { status: "error", detail: `claude mcp add-json falló: ${(r.stderr || r.stdout).trim().slice(0, 300)}` };
    return { status: had ? "updated" : "installed", detail: "configuración de usuario de Claude Code", legacyRemoved: [] };
  },
  uninstall(e, { dryRun }) {
    if (e.run("claude", ["mcp", "get", SERVER_NAME]).status !== 0) return { status: "absent", detail: "Claude Code", legacyRemoved: [] };
    if (dryRun) return { status: "removed", detail: "Claude Code", legacyRemoved: [] };
    const r = e.run("claude", ["mcp", "remove", "--scope", "user", SERVER_NAME]);
    return r.status === 0 ? { status: "removed", detail: "Claude Code", legacyRemoved: [] } : { status: "error", detail: (r.stderr || r.stdout).trim().slice(0, 300) };
  },
};

/** VS Code: se usa su comando oficial «code --add-mcp» (docs de VS Code), que escribe en el perfil de usuario. */
const vscodeClient: Client = {
  id: "vscode",
  name: "VS Code (GitHub Copilot)",
  restartHint: "Recarga VS Code y revisa la lista de servidores MCP (comando «MCP: List Servers»).",
  detect: (e) => e.which("code"),
  install(e, spec, { dryRun }) {
    if (dryRun) return { status: "installed", detail: "code --add-mcp", legacyRemoved: [] };
    const r = e.run("code", ["--add-mcp", JSON.stringify({ name: SERVER_NAME, type: "stdio", ...stdioEntry(spec) })]);
    if (r.status !== 0) return { status: "error", detail: `code --add-mcp falló: ${(r.stderr || r.stdout).trim().slice(0, 300)}` };
    return { status: "installed", detail: "perfil de usuario de VS Code", legacyRemoved: [] };
  },
  uninstall: () => ({ status: "error", detail: "VS Code no ofrece un comando para quitarlo: usa «MCP: Open User Configuration» y borra «sena-zajuna»." }),
};

const hermesClient: Client = {
  id: "hermes",
  name: "Hermes Agent",
  restartHint: "Compruébalo con: hermes mcp test sena-zajuna",
  detect: (e) => e.which("hermes"),
  install(e, spec, { dryRun }) {
    const had = e.run("hermes", ["mcp", "list"]).stdout.includes(SERVER_NAME);
    if (dryRun) return { status: had ? "updated" : "installed", detail: "hermes mcp add", legacyRemoved: [] };
    if (had) e.run("hermes", ["mcp", "remove", SERVER_NAME]);
    const envArgs = Object.entries(spec.env).map(([k, v]) => `${k}=${v}`);
    const r = e.run("hermes", ["mcp", "add", SERVER_NAME, "--command", spec.command, ...(envArgs.length ? ["--env", ...envArgs] : []), "--args", ...spec.args]);
    if (r.status !== 0) return { status: "error", detail: `hermes mcp add falló: ${(r.stderr || r.stdout).trim().slice(0, 300)}` };
    return { status: had ? "updated" : "installed", detail: "configuración de Hermes", legacyRemoved: [] };
  },
  uninstall(e, { dryRun }) {
    if (!e.run("hermes", ["mcp", "list"]).stdout.includes(SERVER_NAME)) return { status: "absent", detail: "Hermes", legacyRemoved: [] };
    if (dryRun) return { status: "removed", detail: "Hermes", legacyRemoved: [] };
    const r = e.run("hermes", ["mcp", "remove", SERVER_NAME]);
    return r.status === 0 ? { status: "removed", detail: "Hermes", legacyRemoved: [] } : { status: "error", detail: (r.stderr || r.stdout).trim().slice(0, 300) };
  },
};

export const CLIENTS: Client[] = [
  jsonClient({
    id: "claude-desktop",
    name: "Claude Desktop",
    restartHint: "Cierra Claude Desktop por completo (Cmd+Q / salir desde la bandeja) y ábrelo de nuevo.",
    key: "mcpServers",
    path: (e) => join(claudeDesktopDir(e), "claude_desktop_config.json"),
    detect: (e) => existsSync(claudeDesktopDir(e)) || hasMacApp(e, "Claude.app"),
    entry: stdioEntry,
  }),
  claudeCodeClient,
  jsonClient({
    id: "cursor",
    name: "Cursor",
    restartHint: "Reinicia Cursor y revisa Configuración → MCP.",
    key: "mcpServers",
    path: (e) => join(e.home, ".cursor", "mcp.json"),
    detect: (e) => existsSync(join(e.home, ".cursor")) || hasMacApp(e, "Cursor.app") || e.which("cursor"),
    entry: stdioEntry,
  }),
  codexClient,
  vscodeClient,
  jsonClient({
    id: "gemini",
    name: "Gemini CLI",
    restartHint: "Abre una sesión nueva de Gemini CLI y comprueba con /mcp.",
    key: "mcpServers",
    path: (e) => join(e.home, ".gemini", "settings.json"),
    detect: (e) => existsSync(join(e.home, ".gemini")) || e.which("gemini"),
    entry: stdioEntry,
  }),
  hermesClient,
];
