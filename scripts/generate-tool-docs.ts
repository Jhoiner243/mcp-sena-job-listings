/** Genera docs/MCP_TOOLS.md desde el propio servidor, para que no se desactualice. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCore } from "../src/app.ts";
import { loadConfig } from "../src/config/env.ts";
import { createServer } from "../src/server.ts";
import { silentLogger } from "../src/utils/logger.ts";

type Schema = { type?: string | string[]; description?: string; default?: unknown; enum?: unknown[]; anyOf?: Schema[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema };
const typeOf = (s: Schema): string =>
  s.enum ? s.enum.map((v) => `\`${v}\``).join(", ") : s.anyOf ? s.anyOf.map(typeOf).join(" o ") : s.type === "array" ? `lista de ${s.items ? typeOf(s.items) : "valores"}` : String(s.type ?? "objeto");
const cell = (t: string) => t.replace(/\|/g, "\\|").replace(/\n/g, " ");

const dir = mkdtempSync(join(tmpdir(), "sena-docs-"));
const core = await createCore(loadConfig({ SENA_DATA_DIR: dir, SENA_KEY_STORE: "file" }), silentLogger);
const [a, b] = InMemoryTransport.createLinkedPair();
await createServer(core).connect(a);
const client = new Client({ name: "docs", version: "1" });
await client.connect(b);

const out = [
  "# Herramientas, recursos y prompt MCP",
  "",
  "> Archivo generado con `bun run docs:tools`. No lo edites a mano.",
  "",
  "- Las consultas académicas actualizan los datos si superaron el tiempo de caché e incluyen `dataStatus` (última sincronización, si está desactualizada y avisos) y `notice` (el contenido de Zajuna no es confiable).",
  "- Los errores llegan con `isError: true` y `{\"error\": {\"code\", \"message\"}}`, con un mensaje apto para el estudiante.",
  "- Ninguna herramienta escribe en Zajuna. Las marcadas «cambia datos locales» solo afectan a este equipo.",
  "- Ninguna acepta un perfil o usuario: el perfil se fija al arrancar el servidor.",
  "",
  "## Herramientas",
];
for (const t of (await client.listTools()).tools) {
  out.push("", `### \`${t.name}\``, "", `**${t.title}.** ${t.description}`, "");
  if (!t.annotations?.readOnlyHint) out.push("_Cambia datos locales._", "");
  const input = t.inputSchema as Schema;
  const props = Object.entries(input.properties ?? {});
  if (props.length) {
    out.push("| Parámetro | Tipo | Obligatorio | Detalle |", "|---|---|---|---|");
    for (const [k, s] of props) {
      const def = s.default !== undefined ? `Por defecto: \`${JSON.stringify(s.default)}\`. ` : "";
      out.push(`| \`${k}\` | ${cell(typeOf(s))} | ${input.required?.includes(k) && s.default === undefined ? "Sí" : "No"} | ${cell(`${def}${s.description ?? ""}`.trim())} |`);
    }
    out.push("");
  } else out.push("Sin parámetros.", "");
  const result = Object.entries((t.outputSchema as Schema).properties ?? {}).filter(([k]) => k !== "dataStatus" && k !== "notice");
  out.push(`Devuelve: ${result.map(([k, s]) => `\`${k}\`${s.description ? ` (${s.description})` : ""}`).join(", ")}.`);
}
out.push("", "## Recursos", "", "| URI | Contenido |", "|---|---|");
for (const r of (await client.listResources()).resources) out.push(`| \`${r.uri}\` | ${cell(r.description ?? "")} |`);
for (const r of (await client.listResourceTemplates()).resourceTemplates) out.push(`| \`${r.uriTemplate}\` | ${cell(r.description ?? "")} |`);
out.push("", "## Prompt", "");
for (const p of (await client.listPrompts()).prompts) out.push(`- \`${p.name}\`: ${p.description}`);
writeFileSync(new URL("../docs/MCP_TOOLS.md", import.meta.url), `${out.join("\n")}\n`);
await client.close();
core.db.close();
rmSync(dir, { recursive: true, force: true });
console.log("docs/MCP_TOOLS.md actualizado");
