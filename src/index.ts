#!/usr/bin/env bun
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCore } from "./app.ts";
import { loadConfig } from "./config/env.ts";
import { createServer } from "./server.ts";
import { toAppError } from "./utils/errors.ts";
import { createLogger } from "./utils/logger.ts";

// stdout es exclusivo del protocolo MCP: cualquier console.log de una dependencia se desvía a stderr.
console.log = console.info = console.debug = console.error;

try {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const core = await createCore(config, logger);
  const server = createServer(core);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    // Cancela un login abierto sin borrar la sesión ya guardada.
    core.auth.cancelLogin();
    await server.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);

  await server.connect(new StdioServerTransport());
  logger.info({ profile: config.profile }, "servidor MCP listo");
} catch (e) {
  const err = toAppError(e);
  console.error(`SENA MCP no pudo iniciar: ${err.message}`);
  process.exit(1);
}
