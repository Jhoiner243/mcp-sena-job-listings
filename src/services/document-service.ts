import { z } from "zod";
import type { ZajunaApi } from "../connectors/zajuna/api-client.ts";
import { extractEvidenceSection, parseGuideHeader, tidyPdfText } from "../connectors/zajuna/document-parser.ts";
import type { Database } from "../database/database.ts";
import type { Activity } from "../domain/activity.ts";
import type { ActivityRecord, ActivityRepository } from "../repositories/activity-repository.ts";
import { stripInvisible } from "../security/untrusted.ts";
import { AppError, toAppError } from "../utils/errors.ts";
import type { Logger } from "../utils/logger.ts";

const named = z.object({ code: z.string(), name: z.string() });
export const guideSchema = z.object({
  title: z.string(),
  url: z.string(),
  programCode: z.string().nullable(),
  projectName: z.string().nullable(),
  phase: z.string().nullable(),
  competences: z.array(named),
  learningOutcomes: z.array(named),
});
export type Guide = z.infer<typeof guideSchema>;

const GUIDE_TITLE = /^gu[ií]a de aprendizaje\s*(\d+)?/i;
const CACHE_MS = 7 * 86_400_000;
const MAX_PAGES = 200;
const MAX_CACHED_DOCS = 20;

/** Lee los documentos oficiales del SENA que enlaza el curso. Son los que traen las instrucciones completas. */
export class DocumentService {
  private readonly texts = new Map<string, Promise<string>>();

  constructor(
    private readonly api: ZajunaApi,
    private readonly activities: ActivityRepository,
    private readonly db: Database,
    private readonly logger: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private text(url: string): Promise<string> {
    let pending = this.texts.get(url);
    if (!pending) {
      pending = this.extract(url).catch((e) => {
        this.texts.delete(url);
        throw e;
      });
      if (this.texts.size >= MAX_CACHED_DOCS) this.texts.delete(this.texts.keys().next().value!);
      this.texts.set(url, pending);
    }
    return pending;
  }

  private async extract(url: string): Promise<string> {
    const bytes = await this.api.documentBytes(url);
    try {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
      if (pdf.numPages > MAX_PAGES) throw new Error(`${pdf.numPages} páginas`);
      const { text } = await extractText(pdf, { mergePages: false });
      return stripInvisible(text.join("\n"));
    } catch (e) {
      throw new AppError("NOT_FOUND", "No se pudo leer un documento del SENA. Ábrelo desde su enlace.", String(e));
    }
  }

  private guidePages(courseId: string): Activity[] {
    return this.activities.list(courseId).map((r) => r.activity).filter((a) => a.type === "page" && a.visibility === "visible" && GUIDE_TITLE.test(a.title));
  }

  /** La URL del PDF de una guía cambia muy poco: se recuerda para no abrir la página cada vez. */
  private async guideUrl(page: Activity): Promise<string | null> {
    const key = `guide-url:${page.id}`;
    const cached = this.db.getJson<{ url: string | null; at: string }>(key);
    if (cached && this.clock().getTime() - Date.parse(cached.at) < CACHE_MS) return cached.url;
    const url = (await this.api.pageDocuments(page.externalId))[0]?.url ?? null;
    this.db.setMeta(key, JSON.stringify({ url, at: this.clock().toISOString() }));
    return url;
  }

  /** Apartado de la guía que describe esta evidencia; null si no tiene código o la guía no lo contiene. */
  async guideSection({ activity }: ActivityRecord): Promise<{ text: string; title: string; url: string } | null> {
    const code = activity.evidenceCode?.value;
    const number = /^GA(\d+)-/.exec(code ?? "")?.[1];
    const page = number && this.guidePages(activity.courseId).find((a) => GUIDE_TITLE.exec(a.title)?.[1] === number);
    if (!code || !page) return null;
    const url = await this.guideUrl(page);
    const text = url && extractEvidenceSection(await this.text(url), code);
    return text ? { text, title: page.title, url: url! } : null;
  }

  /** Documentos enlazados en la propia actividad (normalmente, el instrumento de evaluación). */
  async linked({ activity }: ActivityRecord): Promise<{ title: string; url: string; text: string | null }[]> {
    return Promise.all(activity.documents.slice(0, 4).map(async (d) => {
      const text = await this.text(d.url).catch((e) => {
        this.logger.warn({ detail: toAppError(e).detail }, "documento no leído");
        return null;
      });
      return { ...d, text: text === null ? null : tidyPdfText(text).trim().slice(0, 6_000) };
    }));
  }

  async guides(courseId: string): Promise<{ guides: Guide[]; warnings: string[] }> {
    const warnings: string[] = [];
    const found = await Promise.all(this.guidePages(courseId).map(async (page): Promise<Guide | null> => {
      const key = `guide:${page.id}`;
      const cached = this.db.getJson<{ guide: Guide; at: string }>(key);
      if (cached && this.clock().getTime() - Date.parse(cached.at) < CACHE_MS) return cached.guide;
      try {
        const url = await this.guideUrl(page);
        const header = url ? parseGuideHeader(await this.text(url)) : null;
        if (!url || !header) {
          warnings.push(`«${page.title}» (${page.section}) no sigue el formato oficial de guía; consúltala en Zajuna.`);
          return null;
        }
        if (header.learningOutcomes.length === 0) warnings.push(`No se reconocieron resultados de aprendizaje en «${page.title}» (${page.section}); consúltala en su enlace.`);
        const guide: Guide = { title: page.title, url, ...header };
        this.db.setMeta(key, JSON.stringify({ guide, at: this.clock().toISOString() }));
        return guide;
      } catch (e) {
        const err = toAppError(e);
        this.logger.warn({ code: err.code, detail: err.detail }, "guía no leída");
        warnings.push(`No se pudo leer «${page.title}». ${err.message}`);
        return cached?.guide ?? null;
      }
    }));
    return { guides: found.filter((g) => g !== null), warnings: [...new Set(warnings)] };
  }
}
