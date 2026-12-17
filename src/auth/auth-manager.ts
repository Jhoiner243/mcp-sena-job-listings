import type { AppConfig } from "../config/env.ts";
import { interactiveLogin } from "../connectors/zajuna/browser-client.ts";
import type { ZajunaHttp } from "../connectors/zajuna/client.ts";
import { readPageConfig } from "../connectors/zajuna/page-config.ts";
import { AppError, toAppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";
import type { SessionManager, StoredSession } from "./session-manager.ts";

export type AuthState = "active" | "expired" | "not_authenticated" | "login_in_progress" | "unverified";

export interface AuthStatus {
  state: AuthState;
  message: string;
  sessionCreatedAt: string | null;
  lastVerifiedAt: string | null;
  lastLoginError: string | null;
}

/** Liga el perfil local a una única cuenta de Zajuna; lo implementa la base de datos. */
export interface AccountBinding {
  getBoundUserId(): string | null;
  bindUserId(userId: string): void;
}

type LoginFn = (config: AppConfig, signal?: AbortSignal) => Promise<StoredSession>;

export class AuthManager {
  private pending: { promise: Promise<void>; abort: AbortController } | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly sessions: SessionManager,
    private readonly http: ZajunaHttp,
    private readonly binding: AccountBinding,
    private readonly logger: Logger,
    private readonly login: LoginFn = interactiveLogin,
  ) {}

  /** Arranca el login sin bloquear: los clientes MCP cortan las llamadas largas. */
  startLogin(): { alreadyRunning: boolean } {
    if (this.pending) return { alreadyRunning: true };
    const abort = new AbortController();
    this.lastError = null;
    const promise = this.login(this.config, abort.signal)
      .then((session) => this.accept(session))
      .catch((e) => {
        const err = toAppError(e);
        this.lastError = err.message;
        this.logger.warn({ code: err.code, detail: err.detail }, "inicio de sesión no completado");
      })
      .finally(() => {
        this.pending = null;
      });
    this.pending = { promise, abort };
    return { alreadyRunning: false };
  }

  async waitForLogin(): Promise<AuthStatus> {
    await this.pending?.promise;
    return this.status(false);
  }

  private async accept(session: StoredSession): Promise<void> {
    const bound = this.binding.getBoundUserId();
    if (bound && bound !== session.userId) {
      throw new AppError(
        "ACCOUNT_MISMATCH",
        `El perfil «${this.config.profile}» ya pertenece a otra cuenta de Zajuna. Usa un SENA_PROFILE distinto para cada estudiante.`,
      );
    }
    this.sessions.save(session);
    try {
      // La sesión debe servir también fuera del navegador; si no, el login no fue útil.
      await this.verify();
    } catch (e) {
      const err = toAppError(e);
      if (err.code !== "ZAJUNA_UNAVAILABLE") this.sessions.clear();
      throw new AppError("LOGIN_FAILED", "Iniciaste sesión, pero el conector no pudo usarla para consultar Zajuna.", `${err.code}: ${err.detail ?? err.message}`);
    }
    if (!bound) this.binding.bindUserId(session.userId);
    this.logger.info("sesión de Zajuna guardada");
  }

  async status(verify = true): Promise<AuthStatus> {
    const session = this.sessions.load();
    const make = (state: AuthState, message: string, s = session): AuthStatus => ({
      state,
      message,
      sessionCreatedAt: s?.createdAt ?? null,
      lastVerifiedAt: s?.lastVerifiedAt ?? null,
      lastLoginError: this.lastError,
    });
    if (this.pending) return make("login_in_progress", "Hay una ventana abierta esperando que inicies sesión en Zajuna.");
    if (!session) return make("not_authenticated", this.lastError ?? "No hay una sesión de Zajuna guardada. Usa zajuna_login.");
    if (!verify) return make("unverified", "Hay una sesión guardada; no se ha comprobado contra Zajuna en esta consulta.");
    try {
      return make("active", "La sesión de Zajuna está activa.", await this.verify());
    } catch (e) {
      const err = toAppError(e);
      if (err.code === "SESSION_EXPIRED") return make("expired", err.message);
      this.logger.warn({ code: err.code, detail: err.detail }, "no se pudo verificar la sesión");
      return make("unverified", `No se pudo comprobar la sesión: ${err.message}`);
    }
  }

  /** Visitar /my/ es lo que Moodle usa para prolongar una sesión viva; una expirada exige login humano. */
  private async verify(): Promise<StoredSession> {
    const { userId } = readPageConfig(await this.http.getHtml("/my/"));
    const session = this.sessions.load();
    if (!session) throw new AppError("NOT_AUTHENTICATED", "No hay una sesión de Zajuna guardada.");
    if (userId && userId !== session.userId) throw new AppError("ACCOUNT_MISMATCH", "La sesión corresponde a otra cuenta de Zajuna.");
    session.lastVerifiedAt = new Date().toISOString();
    this.sessions.save(session);
    return session;
  }

  cancelLogin(): void {
    this.pending?.abort.abort();
  }

  async logout(): Promise<boolean> {
    const running = this.pending?.promise;
    this.cancelLogin();
    await running;
    this.lastError = null;
    return this.sessions.clear();
  }
}
