import { z } from "zod";

export const provenanceSchema = z.object({
  source: z.enum(["official_api", "authorized_web_api", "browser"]).describe("browser = página HTML leída con la sesión del estudiante"),
  observedAt: z.string(),
  confidence: z.enum(["confirmed", "inferred", "unknown"]),
  evidence: z.string().optional(),
});
export type DataProvenance = z.infer<typeof provenanceSchema>;

/** Dato deducido de un texto de Zajuna; conserva el texto de origen. */
export const inferredSchema = z.object({
  value: z.string(),
  confidence: z.enum(["confirmed", "inferred"]),
  evidence: z.string(),
});
export type Inferred = z.infer<typeof inferredSchema>;
