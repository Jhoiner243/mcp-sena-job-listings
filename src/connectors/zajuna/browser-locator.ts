import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { AppConfig } from "../../config/env.ts";
import { AppError } from "../../utils/errors.ts";

export interface BrowserChoice {
  name: string;
  /** Ausente solo para el Chromium de Playwright (descargado con «setup»). */
  executablePath?: string;
  source: "system" | "custom" | "bundled";
}

type Candidate = { name: string; path: string };

/** Navegadores basados en Chromium que suelen estar ya instalados, en orden de preferencia. */
export function systemCandidates(platform: NodeJS.Platform = process.platform, env: Record<string, string | undefined> = process.env): Candidate[] {
  if (platform === "darwin") {
    const apps = [["Google Chrome", "Google Chrome"], ["Microsoft Edge", "Microsoft Edge"], ["Brave Browser", "Brave Browser"], ["Chromium", "Chromium"]] as const;
    return ["/Applications", join(homedir(), "Applications")].flatMap((dir) =>
      apps.map(([app, bin]) => ({ name: app, path: join(dir, `${app}.app`, "Contents", "MacOS", bin) })));
  }
  if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter((r): r is string => Boolean(r));
    const apps = [["Google Chrome", "Google\\Chrome\\Application\\chrome.exe"], ["Microsoft Edge", "Microsoft\\Edge\\Application\\msedge.exe"], ["Brave", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"]] as const;
    return apps.flatMap(([name, rel]) => roots.map((r) => ({ name, path: join(r, rel) })));
  }
  return [
    ["Google Chrome", "/usr/bin/google-chrome-stable"], ["Google Chrome", "/usr/bin/google-chrome"], ["Microsoft Edge", "/usr/bin/microsoft-edge"],
    ["Brave", "/usr/bin/brave-browser"], ["Chromium", "/usr/bin/chromium"], ["Chromium", "/usr/bin/chromium-browser"], ["Chromium", "/snap/bin/chromium"],
  ].map(([name, path]) => ({ name: name!, path: path! }));
}

/**
 * Decide qué navegador abrir para que el estudiante inicie sesión.
 * Prefiere uno ya instalado (no hay que descargar nada) y recurre al Chromium de Playwright si no hay ninguno.
 * SENA_BROWSER: «auto» (por defecto), «bundled» o la ruta absoluta de un navegador basado en Chromium.
 * Playwright abre siempre un perfil temporal y vacío: no toca tus contraseñas, historial ni cookies.
 */
export async function findBrowser(config: Pick<AppConfig, "browser">): Promise<BrowserChoice | null> {
  const wanted = config.browser;
  if (wanted !== "auto" && wanted !== "bundled") {
    if (!isAbsolute(wanted) || !existsSync(wanted)) throw new AppError("CONFIG", "SENA_BROWSER debe ser «auto», «bundled» o la ruta completa de un navegador instalado.", wanted);
    return { name: wanted, executablePath: wanted, source: "custom" };
  }
  if (wanted === "auto") {
    const found = systemCandidates().find((c) => existsSync(c.path));
    if (found) return { name: found.name, executablePath: found.path, source: "system" };
  }
  const { chromium } = await import("playwright-core");
  const bundled = chromium.executablePath();
  return existsSync(bundled) ? { name: "Chromium de Playwright", source: "bundled" } : null;
}
