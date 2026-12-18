/** «sena-mcp install» / «sena-mcp uninstall»: configura SENA MCP en los asistentes que elija el estudiante. */
import { createInterface } from "node:readline/promises";
import { CLI } from "../config/constants.ts";
import { CLIENTS, type Client, defaultInstallEnv, findBun, type InstallEnv, launchSpec, type Outcome, PACKAGE_SPEC } from "../install/clients.ts";

export interface InstallArgs {
  mode: "install" | "uninstall";
  clients?: string[];
  all: boolean;
  dryRun: boolean;
  yes: boolean;
  list: boolean;
}

export function parseInstallArgs(argv: string[]): InstallArgs {
  const mode = argv[0] === "uninstall" ? "uninstall" : "install";
  const rest = argv.slice(1);
  const value = (flag: string) => {
    const i = rest.findIndex((a) => a === flag || a.startsWith(`${flag}=`));
    if (i < 0) return undefined;
    return rest[i]!.includes("=") ? rest[i]!.split("=")[1] : rest[i + 1];
  };
  const c = value("--client");
  return {
    mode,
    clients: c ? c.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
    all: rest.includes("--all"),
    dryRun: rest.includes("--dry-run"),
    yes: rest.includes("--yes") || rest.includes("-y"),
    list: rest.includes("--list"),
  };
}

const LABEL: Record<Exclude<Outcome["status"], "error">, string> = {
  installed: "instalado",
  updated: "actualizado",
  unchanged: "ya estaba al día",
  removed: "retirado",
  absent: "no estaba instalado",
};

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } catch {
    // Ctrl+D o entrada cerrada: equivale a no responder (cancelar).
    return "";
  } finally {
    rl.close();
  }
}

export async function runInstall(args: InstallArgs, e: InstallEnv = defaultInstallEnv(), interactive = Boolean(process.stdin.isTTY)): Promise<number> {
  const detected = new Map(CLIENTS.map((c) => [c.id, c.detect(e)]));

  if (args.list) {
    for (const c of CLIENTS) console.log(`${detected.get(c.id) ? "✓" : "·"} ${c.id.padEnd(15)} ${c.name}`);
    return 0;
  }

  let chosen: Client[];
  if (args.clients) {
    const unknown = args.clients.filter((id) => !CLIENTS.some((c) => c.id === id));
    if (unknown.length) {
      console.error(`Cliente desconocido: ${unknown.join(", ")}. Disponibles: ${CLIENTS.map((c) => c.id).join(", ")}`);
      return 1;
    }
    chosen = CLIENTS.filter((c) => args.clients!.includes(c.id));
  } else if (args.all) {
    chosen = CLIENTS.filter((c) => detected.get(c.id));
  } else if (interactive) {
    console.log(args.mode === "install" ? "\n¿En qué asistentes quieres instalar SENA MCP?\n" : "\n¿De qué asistentes quieres quitar SENA MCP?\n");
    CLIENTS.forEach((c, i) => console.log(`  ${String(i + 1).padStart(2)}. ${c.name}${detected.get(c.id) ? "" : "  (no encontrado)"}`));
    const answer = (await ask("\nEscribe los números separados por comas, «t» para todos los encontrados, o Enter para cancelar: ")).toLowerCase();
    if (!answer) {
      console.log("Cancelado. No se cambió nada.");
      return 0;
    }
    if (answer === "t" || answer === "todos") chosen = CLIENTS.filter((c) => detected.get(c.id));
    else {
      const nums = answer.split(/[\s,]+/).map(Number);
      if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > CLIENTS.length)) {
        console.error("Respuesta no válida. No se cambió nada.");
        return 1;
      }
      chosen = [...new Set(nums)].map((n) => CLIENTS[n - 1]!);
    }
  } else {
    console.error(`Indica dónde: ${CLI} ${args.mode} --client ${CLIENTS.map((c) => c.id).join(",")}  (o --all para los encontrados). Usa --list para ver cuáles hay.`);
    return 1;
  }

  if (chosen.length === 0) {
    console.log("No se encontró ningún asistente compatible. Usa --list para ver los disponibles.");
    return 1;
  }

  const spec = launchSpec(e, process.execPath, findBun(e));
  if (args.mode === "install") {
    console.log(`\nSe configurará ${PACKAGE_SPEC} con: ${spec.command} ${spec.args.join(" ")}`);
  }

  // Entradas viejas de este mismo programa (p. ej. «sena» apuntando a src/index.ts): se ofrece retirarlas.
  let removeLegacy = false;
  if (args.mode === "install") {
    const legacy = chosen.flatMap((c) => (c.legacy?.(e) ?? []).map((n) => `${c.name}: «${n}»`));
    if (legacy.length) {
      console.log(`\nEncontré configuraciones anteriores de SENA MCP con otro nombre:\n  ${legacy.join("\n  ")}`);
      if (args.yes) removeLegacy = true;
      else if (interactive) removeLegacy = /^(s|si|sí|y|yes)$/i.test(await ask("¿Las reemplazo por la nueva? Se guarda copia de seguridad (s/N): "));
      else console.log("Se dejan como están (usa --yes para reemplazarlas).");
    }
  }

  if (args.dryRun) console.log("\nSimulación (--dry-run): no se escribe nada.");
  console.log("");
  let failed = 0;
  for (const c of chosen) {
    const r = args.mode === "install" ? c.install(e, spec, { dryRun: args.dryRun, removeLegacy }) : c.uninstall(e, { dryRun: args.dryRun });
    if (r.status === "error") {
      failed++;
      console.log(`✗ ${c.name}: ${r.detail}`);
      continue;
    }
    const label = args.dryRun && r.status !== "unchanged" && r.status !== "absent" ? `se ${{ installed: "instalaría", updated: "actualizaría", removed: "retiraría" }[r.status]}` : LABEL[r.status];
    console.log(`${args.dryRun ? "·" : "✓"} ${c.name}: ${label}${r.detail ? ` (${r.detail})` : ""}`);
    if (r.legacyRemoved.length) console.log(`    retiradas entradas anteriores: ${r.legacyRemoved.join(", ")}`);
    if (r.backup) console.log(`    copia de seguridad: ${r.backup}`);
    if (!args.dryRun && (r.status === "installed" || r.status === "updated" || r.status === "removed")) console.log(`    ${c.restartHint}`);
  }

  if (args.mode === "install" && !args.dryRun && failed < chosen.length) {
    console.log(`\nSi aún no has iniciado sesión: ${CLI} auth`);
  }
  return failed ? 1 : 0;
}

export default async function main(argv: string[]): Promise<void> {
  process.exitCode = await runInstall(parseInstallArgs(argv));
}
