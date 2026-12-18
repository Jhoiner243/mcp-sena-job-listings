import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseInstallArgs, runInstall } from "../../src/commands/install.ts";
import { SERVER_VERSION } from "../../src/config/constants.ts";
import { CLIENTS, findBun, type InstallEnv, launchSpec, removeTomlServer, tomlServerBlock } from "../../src/install/clients.ts";

const client = (id: string) => CLIENTS.find((c) => c.id === id)!;
const spec = { command: "/opt/node/bin/npx", args: ["-y", `@jhoiner243/sena-mcp@${SERVER_VERSION}`], env: { PATH: "/opt/node/bin:/usr/bin:/bin" } };

function fakeEnv(opts: { which?: string[]; runs?: string[][]; runStatus?: (args: string[]) => number; stdout?: (args: string[]) => string } = {}): InstallEnv & { home: string } {
  const home = mkdtempSync(join(tmpdir(), "sena-install-"));
  return {
    home,
    platform: "darwin",
    env: {},
    which: (cmd) => (opts.which ?? []).includes(cmd),
    run: (cmd, args) => {
      opts.runs?.push([cmd, ...args]);
      return { status: opts.runStatus?.([cmd, ...args]) ?? 0, stdout: opts.stdout?.([cmd, ...args]) ?? "", stderr: "" };
    },
    now: () => new Date("2026-12-18T12:00:00Z"),
    appDirs: [join(home, "Applications")],
  };
}

const desktopFile = (home: string) => join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");

afterEach(() => vi.restoreAllMocks());

describe("instalador: Claude Desktop y archivos JSON", () => {
  it("añade la entrada sin tocar lo demás y guarda copia de seguridad", () => {
    const e = fakeEnv();
    const file = desktopFile(e.home);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ preferences: { a: 1 }, mcpServers: { otro: { command: "x" } } }));
    const r = client("claude-desktop").install(e, spec, { dryRun: false, removeLegacy: false });
    expect(r.status).toBe("installed");
    const data = JSON.parse(readFileSync(file, "utf8"));
    expect(data.preferences).toEqual({ a: 1 });
    expect(data.mcpServers.otro).toEqual({ command: "x" });
    expect(data.mcpServers["sena-zajuna"]).toEqual({ command: spec.command, args: spec.args, env: spec.env });
    expect(r.status !== "error" && r.backup && existsSync(r.backup)).toBe(true);
  });

  it("es idempotente y actualiza si cambia la versión", () => {
    const e = fakeEnv();
    const c = client("claude-desktop");
    c.install(e, spec, { dryRun: false, removeLegacy: false });
    expect(c.install(e, spec, { dryRun: false, removeLegacy: false }).status).toBe("unchanged");
    expect(c.install(e, { ...spec, args: ["-y", "@jhoiner243/sena-mcp@9.9.9"] }, { dryRun: false, removeLegacy: false }).status).toBe("updated");
  });

  it("detecta y retira solo con permiso una entrada antigua de este programa", () => {
    const e = fakeEnv();
    const file = desktopFile(e.home);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ mcpServers: { sena: { command: "/x/bun", args: ["run", "/Users/a/dev/mcp-sena-job-listings/src/index.ts"] }, github: { command: "gh" } } }));
    const c = client("claude-desktop");
    expect(c.legacy!(e)).toEqual(["sena"]);
    c.install(e, spec, { dryRun: false, removeLegacy: false });
    expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).mcpServers).sort()).toEqual(["github", "sena", "sena-zajuna"]);
    const r = c.install(e, spec, { dryRun: false, removeLegacy: true });
    expect(r.status !== "error" && r.legacyRemoved).toEqual(["sena"]);
    expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).mcpServers).sort()).toEqual(["github", "sena-zajuna"]);
  });

  it("no reescribe un archivo con comentarios ni uno dañado", () => {
    const e = fakeEnv();
    const file = join(e.home, ".cursor", "mcp.json");
    mkdirSync(join(file, ".."), { recursive: true });
    const original = '{\n  // comentario\n  "mcpServers": {}\n}';
    writeFileSync(file, original);
    expect(client("cursor").install(e, spec, { dryRun: false, removeLegacy: false }).status).toBe("error");
    expect(readFileSync(file, "utf8")).toBe(original);
  });

  it("--dry-run no escribe nada", () => {
    const e = fakeEnv();
    expect(client("gemini").install(e, spec, { dryRun: true, removeLegacy: false }).status).toBe("installed");
    expect(existsSync(join(e.home, ".gemini", "settings.json"))).toBe(false);
  });

  it("desinstala solo su entrada", () => {
    const e = fakeEnv();
    const c = client("cursor");
    c.install(e, spec, { dryRun: false, removeLegacy: false });
    const file = join(e.home, ".cursor", "mcp.json");
    const data = JSON.parse(readFileSync(file, "utf8"));
    data.mcpServers.otro = { command: "y" };
    writeFileSync(file, JSON.stringify(data));
    expect(c.uninstall(e, { dryRun: false }).status).toBe("removed");
    expect(JSON.parse(readFileSync(file, "utf8")).mcpServers).toEqual({ otro: { command: "y" } });
    expect(c.uninstall(e, { dryRun: false }).status).toBe("absent");
  });
});

describe("instalador: ChatGPT / Codex (config.toml)", () => {
  const existing = `model = "gpt-5"\n\n[plugins."pdf@openai"]\nenabled = true\n\n[mcp_servers.context7]\ncommand = "npx"\nargs = ["-y", "@upstash/context7-mcp"]\n`;

  it("añade la tabla, conserva el resto y la reemplaza sin duplicar", () => {
    const e = fakeEnv();
    const file = join(e.home, ".codex", "config.toml");
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, existing);
    const c = client("codex");
    expect(c.install(e, spec, { dryRun: false, removeLegacy: false }).status).toBe("installed");
    expect(c.install(e, { ...spec, args: ["-y", "@jhoiner243/sena-mcp@9.9.9"] }, { dryRun: false, removeLegacy: false }).status).toBe("updated");
    const text = readFileSync(file, "utf8");
    expect(text.match(/\[mcp_servers\.sena-zajuna\]/g)).toHaveLength(1);
    expect(text.match(/\[mcp_servers\.sena-zajuna\.env\]/g)).toHaveLength(1);
    expect(text).toContain("9.9.9");
    expect(text).toContain('[plugins."pdf@openai"]');
    expect(text).toContain("[mcp_servers.context7]");
    expect(text.startsWith('model = "gpt-5"')).toBe(true);
  });

  it("escapa rutas con comillas y barras invertidas (Windows)", () => {
    const block = tomlServerBlock("sena-zajuna", { command: 'C:\\Program Files\\nodejs\\npx.cmd', args: ["-y", 'a"b'], env: {} });
    expect(block).toContain('command = "C:\\\\Program Files\\\\nodejs\\\\npx.cmd"');
    expect(block).toContain('"a\\"b"');
  });

  it("desinstala solo su tabla y sus subtablas", () => {
    const withOurs = `${existing}\n${tomlServerBlock("sena-zajuna", spec)}\n\n[mcp_servers.otro]\ncommand = "z"\n`;
    const { text, found } = removeTomlServer(withOurs, "sena-zajuna");
    expect(found).toBe(true);
    expect(text).not.toContain("sena-zajuna");
    expect(text).toContain("[mcp_servers.otro]");
    expect(text).toContain("[mcp_servers.context7]");
  });
});

describe("instalador: clientes con línea de comandos", () => {
  it("Claude Code usa claude mcp add-json en el ámbito de usuario y reemplaza si existía", () => {
    const runs: string[][] = [];
    const e = fakeEnv({ which: ["claude"], runs, runStatus: () => 0 });
    expect(client("claude-code").install(e, spec, { dryRun: false, removeLegacy: false }).status).toBe("updated");
    expect(runs.map((r) => r.slice(0, 4).join(" "))).toEqual(["claude mcp get sena-zajuna", "claude mcp remove --scope", "claude mcp add-json --scope"]);
    const json = JSON.parse(runs[2]!.at(-1)!);
    expect(json).toMatchObject({ type: "stdio", command: spec.command, args: spec.args });
  });

  it("Hermes pasa las variables y deja --args al final", () => {
    const runs: string[][] = [];
    const e = fakeEnv({ which: ["hermes"], runs, stdout: () => "" });
    client("hermes").install(e, spec, { dryRun: false, removeLegacy: false });
    const add = runs.find((r) => r[2] === "add")!;
    expect(add.slice(0, 6)).toEqual(["hermes", "mcp", "add", "sena-zajuna", "--command", spec.command]);
    expect(add.slice(add.indexOf("--args"))).toEqual(["--args", ...spec.args]);
    expect(add).toContain(`PATH=${spec.env.PATH}`);
  });

  it("informa del error si el comando falla", () => {
    const e = fakeEnv({ which: ["code"], runStatus: () => 1 });
    expect(client("vscode").install(e, spec, { dryRun: false, removeLegacy: false }).status).toBe("error");
  });
});

describe("cómo se lanza el servidor", () => {
  it("usa rutas absolutas y fija PATH para apps de escritorio", () => {
    const s = launchSpec({ platform: "darwin", env: {} }, "/Users/a/.nvm/versions/node/v22/bin/node");
    expect(s.args).toEqual(["-y", `@jhoiner243/sena-mcp@${SERVER_VERSION}`]);
    expect(s.env.PATH?.split(":")[0]).toBe("/Users/a/.nvm/versions/node/v22/bin");
    expect(s.env.SENA_PROFILE).toBeUndefined();
  });
  it("con Bun fuerza su runtime y conserva el perfil elegido", () => {
    const s = launchSpec({ platform: "linux", env: { SENA_PROFILE: "ana" } }, "/usr/bin/node", "/home/a/.bun/bin/bun");
    expect(s).toMatchObject({ command: "/home/a/.bun/bin/bun", args: ["x", "--bun", `@jhoiner243/sena-mcp@${SERVER_VERSION}`] });
    expect(s.env.SENA_PROFILE).toBe("ana");
  });
  it("encuentra Bun en ~/.bun/bin aunque se ejecute con Node", () => {
    const home = mkdtempSync(join(tmpdir(), "sena-bun-"));
    mkdirSync(join(home, ".bun", "bin"), { recursive: true });
    writeFileSync(join(home, ".bun", "bin", "bun"), "");
    const found = findBun({ platform: "linux", env: {}, home });
    expect(process.versions.bun ? found === process.execPath : found === join(home, ".bun", "bin", "bun")).toBe(true);
  });
  it("en Windows no toca PATH", () => {
    expect(launchSpec({ platform: "win32", env: {} }, "C:\\node\\node.exe").env.PATH).toBeUndefined();
  });
});

describe("comando install", () => {
  it("interpreta las opciones", () => {
    expect(parseInstallArgs(["install", "--client", "cursor,codex", "--dry-run"])).toMatchObject({ mode: "install", clients: ["cursor", "codex"], dryRun: true });
    expect(parseInstallArgs(["uninstall", "--client=gemini", "--yes"])).toMatchObject({ mode: "uninstall", clients: ["gemini"], yes: true });
  });

  it("detecta apps de macOS por su carpeta", () => {
    const e = fakeEnv();
    expect(client("codex").detect(e)).toBe(false);
    mkdirSync(join(e.home, "Applications", "ChatGPT.app"), { recursive: true });
    expect(client("codex").detect(e)).toBe(true);
  });

  it("rechaza clientes desconocidos sin escribir", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = fakeEnv();
    expect(await runInstall({ mode: "install", clients: ["chatgpt-web"], all: false, dryRun: false, yes: false, list: false }, e, false)).toBe(1);
    expect(readdirSync(e.home)).toEqual([]);
  });

  it("sin terminal y sin --client no hace nada", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runInstall({ mode: "install", all: false, dryRun: false, yes: false, list: false }, fakeEnv(), false)).toBe(1);
  });

  it("--all instala en los detectados y con --yes reemplaza entradas antiguas", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const e = fakeEnv();
    const file = desktopFile(e.home);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ mcpServers: { sena: { command: "bun", args: ["run", "/x/sena-mcp/src/index.ts"] } } }));
    mkdirSync(join(e.home, ".cursor"));
    expect(await runInstall({ mode: "install", all: true, dryRun: false, yes: true, list: false }, e, false)).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).mcpServers)).toEqual(["sena-zajuna"]);
    expect(JSON.parse(readFileSync(join(e.home, ".cursor", "mcp.json"), "utf8")).mcpServers["sena-zajuna"]).toBeDefined();
    expect(existsSync(join(e.home, ".gemini"))).toBe(false);
  });
});
