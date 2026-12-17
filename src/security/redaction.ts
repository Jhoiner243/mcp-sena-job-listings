const RULES: readonly [RegExp, string][] = [
  [/(sesskey["']?\s*[=:]\s*["']?)[\w-]+/gi, "$1[REDACTADO]"],
  [/(logintoken["']?\s*[=:]\s*["']?)[\w-]+/gi, "$1[REDACTADO]"],
  [/((?:MoodleSession\w*|PHPSESSID|cookiesession1|MOODLEID\w*)\s*[=:]\s*)[^;\s"']+/gi, "$1[REDACTADO]"],
  [/((?:set-)?cookie["']?\s*[=:]\s*["']?)[^\n"']+/gi, "$1[REDACTADO]"],
  [/((?:password|contraseñ?a|passwd|token|wstoken|authorization|secret)["']?\s*[=:]\s*["']?)(?:bearer\s+)?[^\s&"',;]+/gi, "$1[REDACTADO]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[CORREO]"],
  // Documento de identidad colombiano: 8 a 11 dígitos (los id de Moodle son más cortos).
  [/(?<![\d.])\d{8,11}(?!\d)/g, "[NÚMERO]"],
];

export function redact(text: string): string {
  return RULES.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
}

const SENSITIVE_KEY = /pass|contrase|cookie|sesskey|token|secret|authorization|document|email|correo/i;

export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redact(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 5) return "[OMITIDO]";
  if (value instanceof Error) return { name: value.name, message: redact(value.message) };
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? "[REDACTADO]" : redactValue(v, depth + 1)]),
  );
}
