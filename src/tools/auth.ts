import { z } from "zod";
import type { AuthStatus } from "../auth/auth-manager.ts";
import { AppError } from "../utils/errors.ts";
import type { ToolRegistry } from "./shared.ts";

const status = {
  state: z.enum(["active", "expired", "not_authenticated", "login_in_progress", "unverified"]),
  message: z.string(),
  profile: z.string(),
  sessionCreatedAt: z.string().nullable(),
  lastVerifiedAt: z.string().nullable(),
  lastLoginError: z.string().nullable(),
};

export function registerAuthTools(t: ToolRegistry): void {
  const { auth, config, db, api } = t.core;
  const wrap = (s: AuthStatus) => ({ ...s, profile: config.profile });

  t.add("zajuna_auth_status", {
    title: "Estado de la sesión",
    description: "Comprueba si la sesión de Zajuna del estudiante está activa. Úsala después de zajuna_login para saber si ya terminó de entrar.",
    input: {},
    output: status,
    run: async () => wrap(await auth.status()),
  });

  t.add("zajuna_login", {
    title: "Iniciar sesión en Zajuna",
    description:
      "Abre una ventana del navegador en el equipo del estudiante para que entre a Zajuna por sí mismo. Responde de inmediato: consulta zajuna_auth_status para saber cuándo terminó. NUNCA pidas al estudiante su contraseña ni su documento en la conversación.",
    input: {},
    output: status,
    local: "write",
    run: async () => {
      auth.startLogin();
      return wrap(await auth.status(false));
    },
  });

  t.add("zajuna_logout", {
    title: "Cerrar sesión local",
    description: "Elimina la sesión de Zajuna guardada en este equipo. Con deleteData=true borra también cursos, actividades, notas y preferencias guardadas; hazlo solo si el estudiante lo pide expresamente.",
    input: { deleteData: z.boolean().default(false) },
    output: { sessionRemoved: z.boolean(), dataRemoved: z.boolean(), message: z.string() },
    local: "destructive",
    openWorld: false,
    run: async ({ deleteData }) => {
      if (deleteData && t.core.sync.isRunning) throw new AppError("STORAGE", "Hay una sincronización en curso. Espera a que termine para borrar los datos.");
      const sessionRemoved = await auth.logout();
      if (deleteData) db.purge();
      return {
        sessionRemoved,
        dataRemoved: deleteData,
        message: `${sessionRemoved ? "Sesión local eliminada." : "No había una sesión guardada."}${deleteData ? " También se borraron los datos académicos guardados." : ""}`,
      };
    },
  });

  t.add("zajuna_refresh_session", {
    title: "Comprobar y prolongar la sesión",
    description: "Visita el área personal de Zajuna, lo que prolonga una sesión que siga viva. Una sesión expirada no se puede renovar: requiere zajuna_login.",
    input: {},
    output: { ...status, minutesRemaining: z.number().nullable().describe("Minutos de inactividad que Zajuna admite antes de cerrar la sesión") },
    run: async () => {
      const s = await auth.status();
      const seconds = s.state === "active" ? await api.sessionSecondsRemaining().catch(() => null) : null;
      return { ...wrap(s), minutesRemaining: seconds === null ? null : Math.floor(seconds / 60) };
    },
  });
}
