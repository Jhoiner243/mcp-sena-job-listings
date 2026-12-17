import type { AppConfig } from "../../config/env.ts";
import { SERVER_VERSION } from "../../config/constants.ts";
import type { SessionManager, StoredSession } from "../../auth/session-manager.ts";
import { UrlGuard } from "../../security/access-control.ts";
import { AppError, notAuthenticated, sessionExpired } from "../../utils/errors.ts";
import type { Logger } from "../../utils/logger.ts";

export type FetchFn = (input: URL, init: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
}

const MAX_BODY = 12 * 1024 * 1024;

/** Cliente HTTP autenticado: cola con límite de ritmo, reintentos acotados y detección de sesión expirada. */
export class ZajunaHttp {
  readonly guard: UrlGuard;
  private readonly doFetch: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxAttempts: number;
  private active = 0;
  private nextSlot = 0;
  private readonly waiters: (() => void)[] = [];

  constructor(
    private readonly config: AppConfig,
    private readonly sessions: SessionManager,
    private readonly logger: Logger,
    options: HttpOptions = {},
  ) {
    this.guard = new UrlGuard(config.baseUrl);
    this.doFetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxAttempts = options.maxAttempts ?? 3;
  }

  get session(): StoredSession | null {
    return this.sessions.load();
  }

  async getHtml(path: string | URL): Promise<string> {
    let url = this.guard.assertReadable(typeof path === "string" && path.startsWith("/") ? this.config.baseUrl + path : path);
    for (let hop = 0; hop < 4; hop++) {
      const res = await this.request(url, { method: "GET" });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        const target = new URL(res.headers.get("location") ?? "", url);
        if (this.isLogin(target)) throw sessionExpired("redirección al login");
        url = this.guard.assertReadable(target);
        continue;
      }
      return this.readBody(res, url);
    }
    throw new AppError("ZAJUNA_REJECTED", "Zajuna respondió con demasiadas redirecciones.");
  }

  /** Los PDF del Repositorio son públicos: se piden sin cookies ni redirecciones. */
  async getDocument(input: string): Promise<Uint8Array> {
    const url = this.guard.assertDocument(input);
    const res = await this.request(url, { method: "GET" }, false);
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BODY) {
      await res.body?.cancel();
      throw new AppError("NOT_FOUND", "No se pudo descargar un documento del SENA.", `HTTP ${res.status} ${url.pathname}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BODY || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      throw new AppError("NOT_FOUND", "Un documento del SENA no tiene el formato esperado.", url.pathname);
    }
    return bytes;
  }

  async postAjax(functionName: string, sesskey: string, args: unknown): Promise<unknown> {
    const url = new URL(`${this.config.baseUrl}/lib/ajax/service.php`);
    url.searchParams.set("sesskey", sesskey);
    url.searchParams.set("info", functionName);
    const res = await this.request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "XMLHttpRequest" },
      body: JSON.stringify([{ index: 0, methodname: functionName, args }]),
    });
    if (res.status >= 300 && res.status < 400) throw sessionExpired("AJAX redirigido");
    const text = await this.readBody(res, url);
    try {
      return JSON.parse(text);
    } catch {
      throw new AppError("ZAJUNA_REJECTED", "Zajuna respondió con un formato inesperado.", `AJAX ${functionName} no devolvió JSON`);
    }
  }

  private isLogin(url: URL): boolean {
    const base = new URL(this.config.baseUrl);
    if (url.origin !== base.origin) return false;
    // Sin sesión, Zajuna redirige al login de Moodle o a la portada del portal.
    return url.pathname.startsWith(`${base.pathname}/login/`) || url.pathname === "/" || url.pathname === "/index.php" || url.pathname === `${base.pathname}/`;
  }

  private async readBody(res: Response, url: URL): Promise<string> {
    if (res.status === 403 || res.status === 406) {
      // Un 403 viene del cortafuegos: este código detiene la sincronización en vez de insistir.
      throw new AppError("ZAJUNA_UNAVAILABLE", "Zajuna rechazó la solicitud. Espera unos minutos antes de volver a intentarlo.", `HTTP ${res.status} ${url.pathname}`);
    }
    if (res.status === 404) throw new AppError("NOT_FOUND", "Zajuna no encontró la página solicitada.", url.pathname);
    if (!res.ok) throw new AppError("ZAJUNA_UNAVAILABLE", "Zajuna no respondió correctamente. Inténtalo más tarde.", `HTTP ${res.status} ${url.pathname}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BODY) throw new AppError("ZAJUNA_REJECTED", "La página de Zajuna es demasiado grande.");
    const text = await res.text();
    if (text.length > MAX_BODY) throw new AppError("ZAJUNA_REJECTED", "La página de Zajuna es demasiado grande.");
    return text;
  }

  private async request(url: URL, init: RequestInit, authenticated = true): Promise<Response> {
    await this.acquire();
    try {
      for (let attempt = 1; ; attempt++) {
        const session = authenticated ? this.sessions.load() : null;
        if (authenticated && !session) throw notAuthenticated();
        await this.pace();
        let failure: string;
        let retryAfterMs = 0;
        try {
          const res = await this.doFetch(url, {
            ...init,
            redirect: "manual",
            signal: AbortSignal.timeout(this.config.requestTimeoutMs),
            headers: {
              accept: "text/html,application/json;q=0.9",
              "accept-language": "es-CO,es;q=0.9",
              ...(init.headers as Record<string, string> | undefined),
              "user-agent": `${session?.userAgent ?? "Mozilla/5.0"} SenaMCP/${SERVER_VERSION}`,
              ...(session ? { cookie: session.cookies.map((c) => `${c.name}=${c.value}`).join("; ") } : {}),
            },
          });
          this.logger.debug({ path: url.pathname, status: res.status, attempt }, "solicitud a Zajuna");
          if (res.status !== 429 && res.status < 500) {
            if (session) this.absorbCookies(session, res);
            return res;
          }
          failure = `HTTP ${res.status}`;
          const ra = Number(res.headers.get("retry-after"));
          if (Number.isFinite(ra) && ra > 0) retryAfterMs = Math.min(ra * 1000, 60_000);
          await res.body?.cancel();
        } catch (e) {
          failure = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        }
        if (attempt >= this.maxAttempts) {
          throw new AppError("ZAJUNA_UNAVAILABLE", "Zajuna no respondió. Inténtalo de nuevo en unos minutos.", `${url.pathname}: ${failure}`);
        }
        await this.sleep(Math.max(retryAfterMs, 500 * 2 ** (attempt - 1) + Math.random() * 250));
      }
    } finally {
      this.release();
    }
  }

  /** Moodle puede rotar cookies. Si el servidor entrega otra sesión, la actual dejó de valer: no se guarda. */
  private absorbCookies(session: StoredSession, res: Response): void {
    let changed = false;
    for (const line of res.headers.getSetCookie()) {
      const m = /^([^=;\s]+)=([^;]*)/.exec(line);
      if (!m || m[1]!.startsWith("MoodleSession") || m[2] === "deleted" || m[2] === "") continue;
      const current = session.cookies.find((c) => c.name === m[1]);
      if (current && current.value !== m[2]) {
        current.value = m[2]!;
        changed = true;
      }
    }
    if (changed) this.sessions.save(session);
  }

  private async acquire(): Promise<void> {
    if (this.active < this.config.maxConcurrency) {
      this.active++;
      return;
    }
    // El turno se transfiere directamente en release(), sin liberar el cupo entre medias.
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active--;
  }

  private async pace(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + this.config.minRequestIntervalMs;
    if (slot > now) await this.sleep(slot - now);
  }
}
