import { CLI } from "../../config/constants.ts";
import type { AppConfig } from "../../config/env.ts";
import type { StoredSession } from "../../auth/session-manager.ts";
import { AppError } from "../../utils/errors.ts";
import { findBrowser } from "./browser-locator.ts";
import { readPageConfig } from "./page-config.ts";

/**
 * Abre una ventana visible para que el estudiante inicie sesión por sí mismo.
 * No lee, rellena ni registra formularios: solo espera a que Zajuna acepte la sesión
 * y conserva las cookies del dominio. CAPTCHA o MFA los resuelve la persona.
 */
export async function interactiveLogin(config: AppConfig, signal?: AbortSignal): Promise<StoredSession> {
  const { chromium } = await import("playwright-core");
  const choice = await findBrowser(config);
  if (!choice) throw new AppError("LOGIN_FAILED", `No se encontró un navegador. Instala Chrome o Edge, o ejecuta «${CLI} setup».`);
  let browser;
  try {
    browser = await chromium.launch({ headless: false, executablePath: choice.executablePath });
  } catch (e) {
    throw new AppError("LOGIN_FAILED", `No se pudo abrir el navegador. Ejecuta «${CLI} setup» para instalarlo.`, String(e));
  }
  const close = () => void browser.close().catch(() => {});
  signal?.addEventListener("abort", close, { once: true });
  try {
    const context = await browser.newContext({ locale: "es-CO", timezoneId: config.timezone });
    const page = await context.newPage();
    try {
      await page.goto(config.origin, { waitUntil: "domcontentloaded", timeout: 60_000 });
    } catch (e) {
      throw new AppError("ZAJUNA_UNAVAILABLE", "Zajuna no respondió al abrir la página de inicio de sesión.", String(e));
    }
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const deadline = Date.now() + config.loginTimeoutMs;

    while (Date.now() < deadline) {
      if (signal?.aborted) throw new AppError("LOGIN_FAILED", "El inicio de sesión se canceló.");
      if (!browser.isConnected() || context.pages().length === 0) {
        throw new AppError("LOGIN_FAILED", "La ventana se cerró antes de completar el inicio de sesión.");
      }
      const inMoodle = context.pages().some((p) => p.url().startsWith(`${config.baseUrl}/`) && !p.url().includes("/login/"));
      if (inMoodle) {
        const res = await context.request.get(`${config.baseUrl}/my/`, { maxRedirects: 0, timeout: 30_000 }).catch(() => null);
        if (res?.status() === 200) {
          const { sesskey, userId } = readPageConfig(await res.text());
          if (sesskey && userId) {
            const now = new Date().toISOString();
            // La barra final importa: la cookie de Moodle tiene path=/zajuna/ y no coincide con /zajuna.
            const cookies = (await context.cookies(`${config.baseUrl}/`)).map(({ name, value, path }) => ({ name, value, path }));
            if (!cookies.some((c) => c.name.startsWith("MoodleSession"))) {
              throw new AppError("LOGIN_FAILED", "Zajuna aceptó el ingreso, pero no se pudo conservar la sesión.", "falta la cookie MoodleSession");
            }
            return { cookies, userAgent, userId, createdAt: now, lastVerifiedAt: now };
          }
        }
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
    throw new AppError("LOGIN_FAILED", "Se agotó el tiempo para iniciar sesión. Inténtalo de nuevo.");
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (!browser.isConnected()) throw new AppError("LOGIN_FAILED", "La ventana se cerró antes de completar el inicio de sesión.");
    throw new AppError("LOGIN_FAILED", "No se pudo iniciar sesión en Zajuna.", String(e));
  } finally {
    signal?.removeEventListener("abort", close);
    await browser.close().catch(() => {});
  }
}
