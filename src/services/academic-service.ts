import type { AuthManager } from "../auth/auth-manager.ts";
import type { AppConfig } from "../config/env.ts";
import type { Database } from "../database/database.ts";
import type { ActivityRecord } from "../repositories/activity-repository.ts";
import { localIso } from "../utils/dates.ts";
import { AppError, notAuthenticated, toAppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";
import { isDetailModule, type SynchronizationService } from "./synchronization-service.ts";
import type { TaskService } from "./task-service.ts";
import { preferencesSchema, type Preferences } from "./weekly-planner.ts";

export interface DataStatus {
  lastSyncAt: string | null;
  stale: boolean;
  complete: boolean;
  warnings: string[];
}

/** Los clientes MCP suelen cortar a los 60 s: se responde antes con lo que haya, avisando. */
const MAX_WAIT_MS = 45_000;

/** Tras un fallo parcial se espera antes de repetir todo: si no, cada consulta volvería a cargar a Zajuna. */
const PARTIAL_COOLDOWN_MS = 120_000;

/** Decide cuándo actualizar y describe siempre la frescura de lo que se entrega. */
export class AcademicService {
  constructor(
    private readonly config: AppConfig,
    private readonly db: Database,
    private readonly auth: AuthManager,
    readonly sync: SynchronizationService,
    readonly tasks: TaskService,
    private readonly logger: Logger,
    private readonly hasSession: () => boolean,
    private readonly maxWaitMs = MAX_WAIT_MS,
  ) {}

  get timezone(): string {
    return this.config.timezone;
  }

  async ensureFresh(force = false): Promise<DataStatus> {
    const warnings: string[] = [];
    const hasData = () => this.sync.lastReport() !== null && this.sync.lastReport()!.outcome !== "failed" || this.sync.lastSuccessAt() !== null;
    if (!this.hasSession()) {
      if (!hasData()) throw notAuthenticated();
      warnings.push("No hay una sesión activa: se muestran datos guardados. Inicia sesión con zajuna_login para actualizarlos.");
    } else if (force || (this.sync.isStale() && !this.coolingDown())) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((r) => { timer = setTimeout(() => r(null), this.maxWaitMs); });
      const report = await Promise.race([this.sync.syncAll(force), timeout]);
      clearTimeout(timer);
      if (report === null) {
        if (!hasData()) throw new AppError("NO_DATA", "La primera sincronización sigue en curso. Vuelve a consultar en un minuto; todavía no se puede afirmar nada sobre tus pendientes.");
        warnings.push("La actualización sigue en curso: estos datos pueden estar incompletos.");
      } else if (report.outcome === "failed" && !hasData()) {
        const i = report.issues[0];
        throw new AppError((i?.code as AppError["code"]) ?? "NO_DATA", `${i?.message ?? "No se pudo consultar Zajuna."} Esto no significa que no tengas pendientes.`);
      }
    }
    return this.status(warnings);
  }

  private coolingDown(): boolean {
    const last = this.sync.lastReport();
    return last?.outcome === "partial" && this.tasks.now().getTime() - Date.parse(last.finishedAt) < PARTIAL_COOLDOWN_MS;
  }

  status(extra: string[] = []): DataStatus {
    const report = this.sync.lastReport();
    const last = this.sync.lastSuccessAt();
    const warnings = [...extra];
    if (report && report.outcome !== "ok") {
      for (const m of new Set(report.issues.map((i) => i.message))) warnings.push(m);
      warnings.push("La última actualización no se completó: puede faltar información y no debe interpretarse como ausencia de pendientes.");
    }
    const stale = this.sync.isStale();
    if (stale && last) warnings.push("La información puede estar desactualizada. Usa sync_now para actualizarla.");
    return { lastSyncAt: last ? localIso(new Date(last), this.config.timezone) : null, stale, complete: report?.outcome === "ok", warnings: [...new Set(warnings)] };
  }

  /** Abre la actividad si el detalle guardado es viejo. Si falla, entrega lo guardado con una advertencia. */
  async detail(id: string): Promise<{ record: ActivityRecord; warning: string | null }> {
    const record = this.tasks.requireActivity(id);
    const { detailSyncedAt, activity } = record;
    const fresh = detailSyncedAt !== null && this.tasks.now().getTime() - Date.parse(detailSyncedAt) < this.config.cacheTtlMs;
    if (fresh || !isDetailModule(activity.type)) return { record, warning: null };
    try {
      if (!this.hasSession()) throw notAuthenticated();
      await this.sync.syncDetail(record);
      return { record: this.tasks.requireActivity(activity.id), warning: null };
    } catch (e) {
      const err = toAppError(e);
      this.logger.warn({ code: err.code, detail: err.detail }, "detalle no actualizado");
      return { record, warning: detailSyncedAt ? `Se muestran instrucciones guardadas. ${err.message}` : `No se pudieron obtener las instrucciones. ${err.message}` };
    }
  }

  preferences(): Preferences {
    return preferencesSchema.parse(this.db.getJson("preferences") ?? {});
  }

  savePreferences(patch: Partial<Preferences>): Preferences {
    const current = this.preferences();
    const next = preferencesSchema.parse({
      weekStart: patch.weekStart ?? current.weekStart,
      availability: { ...current.availability, ...patch.availability },
      hoursByType: { ...current.hoursByType, ...patch.hoursByType },
      hoursByActivity: { ...current.hoursByActivity, ...patch.hoursByActivity },
    });
    this.db.setMeta("preferences", JSON.stringify(next));
    return next;
  }

  get authManager(): AuthManager {
    return this.auth;
  }
}
