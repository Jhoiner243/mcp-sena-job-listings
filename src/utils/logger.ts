import pino from "pino";
import { redact, redactValue } from "../security/redaction.ts";

export type Logger = Pick<pino.Logger, "debug" | "info" | "warn" | "error">;

/** stdout está reservado para el protocolo MCP: los logs van siempre a stderr. */
export function createLogger(level: string, destination: pino.DestinationStream = pino.destination({ dest: 2, sync: true })): Logger {
  return pino(
    {
      level,
      base: { app: "sena-mcp" },
      hooks: {
        logMethod(args, method) {
          const clean = (args as unknown[]).map((a) => (typeof a === "string" ? redact(a) : redactValue(a)));
          (method as (...a: unknown[]) => void).apply(this, clean);
        },
      },
    },
    destination,
  );
}

export const silentLogger: Logger = pino({ level: "silent" });
