import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Core } from "../app.ts";
import type { DataStatus } from "../services/academic-service.ts";
import { taskSchema, type Task } from "../domain/deadline.ts";
import { UNTRUSTED_NOTICE } from "../security/untrusted.ts";
import { toAppError } from "../utils/errors.ts";

export const dataStatusSchema = z.object({
  lastSyncAt: z.string().nullable().describe("Última sincronización completa"),
  stale: z.boolean(),
  complete: z.boolean().describe("false = la última actualización tuvo fallos; puede faltar información"),
  warnings: z.array(z.string()),
});

/** En los listados se omiten textos largos; get_activity_details entrega todo. */
export const taskItemSchema = taskSchema.omit({ statusReason: true, section: true, learningOutcome: true, trainingGroup: true, courseId: true, url: true });
export type TaskItem = z.infer<typeof taskItemSchema>;
export const toItem = ({ statusReason: _a, section: _b, learningOutcome: _c, trainingGroup: _d, courseId: _e, url: _f, ...item }: Task): TaskItem => item;

export const summarySchema = z.object({
  total: z.number(),
  pending: z.number().describe("Incluye las vencidas"),
  overdue: z.number(),
  submitted: z.number().describe("Incluye las calificadas"),
  graded: z.number(),
  unknown: z.number().describe("Sin información suficiente; no se cuentan como pendientes"),
});

export const idSchema = z.string().min(1).max(64).regex(/^(?:(?:activity|course):)?\d+$/, "identificador no válido");
export const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "usa el formato AAAA-MM-DD");
export const courseFilter = { courseId: idSchema.optional().describe("Limita la consulta a un curso (id de get_my_courses)") };
export const paging = {
  limit: z.number().int().min(1).max(100).default(40),
  offset: z.number().int().min(0).default(0),
};

export const listShape = {
  total: z.number().describe("Resultados que cumplen el filtro, antes de paginar"),
  nextOffset: z.number().nullable(),
  tasks: z.array(taskItemSchema),
};

export function paginate(tasks: readonly Task[], { limit, offset }: { limit: number; offset: number }) {
  const page = tasks.slice(offset, offset + limit);
  return { total: tasks.length, nextOffset: offset + page.length < tasks.length ? offset + page.length : null, tasks: page.map(toItem) };
}

interface ToolSpec<I extends z.ZodRawShape, O extends z.ZodRawShape> {
  title: string;
  description: string;
  input: I;
  output: O;
  /** Cambia algo en este equipo (sesión, preferencias). Ninguna herramienta modifica Zajuna. */
  local?: "write" | "destructive";
  openWorld?: boolean;
  run: (args: z.output<z.ZodObject<I>>) => Promise<z.input<z.ZodObject<O>>>;
}

export class ToolRegistry {
  constructor(private readonly server: McpServer, readonly core: Core) {}

  add<I extends z.ZodRawShape, O extends z.ZodRawShape>(name: string, spec: ToolSpec<I, O>): void {
    const input = z.strictObject(spec.input);
    const output = z.object(spec.output);
    this.server.registerTool(
      name,
      {
        title: spec.title,
        description: spec.description,
        inputSchema: input,
        outputSchema: output,
        annotations: {
          title: spec.title,
          readOnlyHint: !spec.local,
          destructiveHint: spec.local === "destructive",
          idempotentHint: true,
          openWorldHint: spec.openWorld ?? true,
        },
      },
      async (args: unknown) => {
        try {
          const result = output.parse(await spec.run(args as z.output<z.ZodObject<I>>));
          this.core.db.audit(name, "ok");
          return { structuredContent: result as Record<string, unknown>, content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (e) {
          const err = toAppError(e);
          this.core.logger.error({ tool: name, code: err.code, detail: err.detail }, err.message);
          this.core.db.audit(name, err.code);
          return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: { code: err.code, message: err.message } }) }] };
        }
      },
    );
  }

  /** Herramienta académica: actualiza si hace falta y adjunta siempre frescura y aviso de contenido externo. */
  query<I extends z.ZodRawShape, O extends z.ZodRawShape>(
    name: string,
    spec: Omit<ToolSpec<I, O>, "run" | "local"> & { run: (args: z.output<z.ZodObject<I>>) => Promise<z.input<z.ZodObject<O>>> | z.input<z.ZodObject<O>> },
  ): void {
    this.add(name, {
      ...spec,
      output: { ...spec.output, dataStatus: dataStatusSchema, notice: z.string() },
      run: async (args) => {
        const dataStatus: DataStatus = await this.core.academic.ensureFresh();
        return { ...(await spec.run(args as z.output<z.ZodObject<I>>)), dataStatus, notice: UNTRUSTED_NOTICE } as never;
      },
    });
  }
}
