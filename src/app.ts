import { AuthManager } from "./auth/auth-manager.ts";
import { loadVaultKey } from "./auth/credential-vault.ts";
import { SessionManager } from "./auth/session-manager.ts";
import type { AppConfig } from "./config/env.ts";
import { ZajunaApi } from "./connectors/zajuna/api-client.ts";
import { ZajunaHttp, type HttpOptions } from "./connectors/zajuna/client.ts";
import { Database } from "./database/database.ts";
import { ActivityRepository } from "./repositories/activity-repository.ts";
import { CourseRepository } from "./repositories/course-repository.ts";
import { Cipher } from "./security/encryption.ts";
import { AcademicService } from "./services/academic-service.ts";
import { DocumentService } from "./services/document-service.ts";
import { SynchronizationService } from "./services/synchronization-service.ts";
import { TaskService } from "./services/task-service.ts";
import type { Logger } from "./utils/logger.ts";

export interface CoreOptions {
  http?: HttpOptions;
  clock?: () => Date;
  login?: ConstructorParameters<typeof AuthManager>[5];
}

export async function createCore(config: AppConfig, logger: Logger, options: CoreOptions = {}) {
  const vault = await loadVaultKey(config, logger);
  const cipher = new Cipher(vault.key);
  const db = Database.open(config.profileDir);
  db.applyRetention(config.retentionDays);
  const sessions = new SessionManager(config.profileDir, cipher);
  const http = new ZajunaHttp(config, sessions, logger, options.http);
  const auth = new AuthManager(config, sessions, http, db, logger, options.login);
  const api = new ZajunaApi(config, http);
  const courses = new CourseRepository(db, cipher);
  const activities = new ActivityRepository(db, cipher);
  const sync = new SynchronizationService(config, api, db, courses, activities, logger, options.clock);
  const tasks = new TaskService(config, courses, activities, options.clock);
  const documents = new DocumentService(api, activities, db, logger, options.clock);
  const academic = new AcademicService(config, db, auth, sync, tasks, logger, () => sessions.load() !== null);
  return { config, logger, vault, cipher, db, sessions, http, auth, api, courses, activities, sync, tasks, documents, academic };
}
export type Core = Awaited<ReturnType<typeof createCore>>;
