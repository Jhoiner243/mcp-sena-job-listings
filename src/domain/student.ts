import { z } from "zod";

/** Solo lo necesario: no se guardan nombre, documento ni correo. */
export const studentSchema = z.object({
  profile: z.string(),
  linked: z.boolean().describe("Si el perfil ya está ligado a una cuenta de Zajuna"),
  lastSyncAt: z.string().nullable(),
});
export type Student = z.infer<typeof studentSchema>;
