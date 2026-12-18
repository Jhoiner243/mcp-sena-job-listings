import { CLI } from "../config/constants.ts";
import type { Core } from "../app.ts";
import { AppError, toAppError } from "../utils/errors.ts";

export interface Check {
  name: string;
  status: "ok" | "warning" | "error";
  message: string;
}

/** Comprobaciones en lenguaje sencillo; las comparten la herramienta MCP y «CLI doctor». */
export async function diagnose(core: Core): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, status: Check["status"], message: string) => void checks.push({ name, status, message });

  add("Cifrado", core.vault.backend === "keychain" ? "ok" : "warning",
    core.vault.backend === "keychain" ? "La clave está en el llavero del sistema." : "La clave está en un archivo con permisos restringidos, porque el llavero no está en uso.");

  try {
    const { findBrowser } = await import("../connectors/zajuna/browser-locator.ts");
    const browser = await findBrowser(core.config);
    add("Navegador", browser ? "ok" : "error", browser ? `Se usará ${browser.name} para iniciar sesión.` : `No hay un navegador compatible. Instala Chrome o Edge, o ejecuta «${CLI} setup».`);
  } catch (e) {
    core.logger.warn({ detail: String(e) }, "diagnóstico: navegador");
    add("Navegador", "error", e instanceof AppError ? e.message : `No se pudo comprobar el navegador. Ejecuta «${CLI} setup».`);
  }

  const auth = await core.auth.status();
  add("Sesión", auth.state === "active" ? "ok" : auth.state === "expired" || auth.state === "not_authenticated" ? "error" : "warning", auth.message);

  if (auth.state === "active") {
    const probe = async (name: string, fn: () => Promise<string>) => {
      try {
        add(name, "ok", await fn());
      } catch (e) {
        const err = toAppError(e);
        core.logger.warn({ code: err.code, detail: err.detail }, `diagnóstico: ${name}`);
        add(name, "error", err.message);
      }
    };
    await probe("Cursos", async () => {
      const n = (await core.api.listCourses()).length;
      return n ? `Zajuna devuelve ${n} curso(s).` : "Zajuna respondió, pero no tienes cursos inscritos.";
    });
    const course = core.courses.list()[0];
    if (course) {
      await probe("Estructura del curso", async () => `Se reconocen ${(await core.api.courseModules(course.externalId)).length} elementos.`);
      await probe("Tareas", async () => `Se reconocen ${(await core.api.assignments(course.externalId)).length} tareas y su estado.`);
      await probe("Calificaciones", async () => `Se reconocen ${(await core.api.grades(course.externalId)).length} ítems de calificación.`);
    }
  }

  const s = core.academic.status();
  add("Datos guardados", s.lastSyncAt ? (s.complete && !s.stale ? "ok" : "warning") : "warning",
    s.lastSyncAt ? `Última actualización completa: ${s.lastSyncAt}. ${s.warnings.join(" ")}`.trim() : "Todavía no hay una sincronización completa.");
  return checks;
}
