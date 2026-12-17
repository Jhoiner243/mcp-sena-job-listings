import { createCore } from "../src/app.ts";
import { loadConfig } from "../src/config/env.ts";
import { diagnose } from "../src/services/diagnostics-service.ts";
import { toAppError } from "../src/utils/errors.ts";
import { createLogger } from "../src/utils/logger.ts";

try {
  const config = loadConfig();
  const core = await createCore(config, createLogger(process.argv.includes("--detalle") ? "debug" : "silent"));
  console.log(`Diagnóstico del perfil «${config.profile}»\n`);
  const checks = await diagnose(core);
  for (const c of checks) console.log(`${{ ok: "✓", warning: "!", error: "✗" }[c.status]} ${c.name}: ${c.message}`);
  const failed = checks.some((c) => c.status === "error");
  console.log(failed ? "\nHay problemas por resolver. Añade --detalle para ver información técnica." : "\nTodo listo.");
  core.db.close();
  process.exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`✗ ${toAppError(e).message}`);
  process.exitCode = 1;
}
