import { CLI } from "../config/constants.ts";
export type ErrorCode =
  | "CONFIG"
  | "NOT_AUTHENTICATED"
  | "SESSION_EXPIRED"
  | "LOGIN_FAILED"
  | "ACCOUNT_MISMATCH"
  | "BLOCKED_URL"
  | "ZAJUNA_UNAVAILABLE"
  | "ZAJUNA_REJECTED"
  | "PARSER_DRIFT"
  | "NOT_FOUND"
  | "NO_DATA"
  | "INVALID_INPUT"
  | "STORAGE"
  | "INTERNAL";

/** `message` es apto para el estudiante; `detail` va únicamente a los logs locales. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;
  constructor(code: ErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.detail = detail;
  }
}

export const notAuthenticated = () =>
  new AppError("NOT_AUTHENTICATED", `No has iniciado sesión en Zajuna. Usa zajuna_login o ejecuta «${CLI} auth».`);

export const sessionExpired = (detail?: string) =>
  new AppError("SESSION_EXPIRED", `La sesión de Zajuna expiró. Vuelve a iniciar sesión con zajuna_login o «${CLI} auth».`, detail);

export class ParserDriftError extends AppError {
  constructor(page: string, missing: string) {
    super(
      "PARSER_DRIFT",
      `Zajuna mostró una página con una estructura que el conector no reconoce. No se puede confirmar la información; ejecuta «${CLI} doctor».`,
      `página=${page}; falta=${missing}`,
    );
    this.name = "ParserDriftError";
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  return new AppError(
    "INTERNAL",
    "Ocurrió un error inesperado en el conector. Los detalles quedaron en el registro local.",
    error instanceof Error ? `${error.name}: ${error.message}` : String(error),
  );
}
