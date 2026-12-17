import { spawn } from "node:child_process";
import { afterEach, beforeEach, expect, it } from "vitest";
import { tempDir } from "../fixtures/core.ts";

let tmp: ReturnType<typeof tempDir>;
beforeEach(() => { tmp = tempDir(); });
afterEach(() => tmp.remove());

it("STDIO con Bun: stdout solo lleva JSON-RPC, los logs van a stderr y termina al cerrar stdin", async () => {
  const child = spawn("bun", ["run", "src/index.ts"], { env: { ...process.env, SENA_DATA_DIR: tmp.dir, SENA_KEY_STORE: "file", SENA_LOG_LEVEL: "debug" } });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const exit = new Promise<number | null>((r) => child.on("exit", r));
  const send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  const until = async (id: number) => {
    for (let i = 0; i < 200 && !out.includes(`"id":${id}`); i++) await new Promise((r) => setTimeout(r, 50));
  };
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  await until(1);
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/call", params: { name: "get_my_courses", arguments: {} } });
  await until(2);
  child.stdin.end();
  expect(await exit).toBe(0);
  const lines = out.trim().split("\n").map((l) => JSON.parse(l));
  expect(lines.map((l) => l.id)).toEqual([1, 2]);
  expect(lines[1].result.isError).toBe(true);
  expect(err).toContain("servidor MCP listo");
});
