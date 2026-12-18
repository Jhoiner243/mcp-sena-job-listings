import { createCore } from "../app.ts";
import { loadConfig } from "../config/env.ts";
import { toAppError } from "../utils/errors.ts";
import { createLogger } from "../utils/logger.ts";

try {
  const config = loadConfig();
  const core = await createCore(config, createLogger(process.env.SENA_LOG_LEVEL ? config.logLevel : "warn"));
  console.log("Se abrirá una ventana de Zajuna. Inicia sesión allí; tu contraseña no pasa por este programa.");
  core.auth.startLogin();
  const status = await core.auth.waitForLogin();
  if (status.lastLoginError || status.state === "not_authenticated") {
    console.error(`✗ ${status.lastLoginError ?? status.message}`);
    process.exitCode = 1;
  } else {
    console.log("✓ Sesión guardada y cifrada en este equipo.");
  }
  core.db.close();
} catch (e) {
  console.error(`✗ ${toAppError(e).message}`);
  process.exitCode = 1;
}
