export const SERVER_NAME = "sena-zajuna";
export const SERVER_VERSION = "0.1.1";
export const PACKAGE_NAME = "@jhoiner243/sena-mcp";
/** Cómo se invoca el programa en los mensajes al estudiante (funciona sin instalar nada globalmente). */
export const CLI = `npx -y ${PACKAGE_NAME}@${SERVER_VERSION}`;

export const ZAJUNA_ORIGIN = "https://zajuna.sena.edu.co";
/** Ruta base de Moodle dentro del portal (verificada con tool_mobile_get_public_config). */
export const MOODLE_PATH = "/zajuna";
export const DEFAULT_TIMEZONE = "America/Bogota";

/** Prefijos de ruta que el cliente de lectura puede abrir con GET. Todo lo demás se rechaza. */
export const ALLOWED_GET_PATHS: readonly RegExp[] = [
  /^\/my\/(index\.php|courses\.php)?$/,
  /^\/course\/view\.php$/,
  /^\/course\/section\.php$/,
  /^\/mod\/assign\/view\.php$/,
  /^\/mod\/assign\/index\.php$/,
  // view.php de foro y cuestionario solo muestra la portada; attempt.php y post.php quedan fuera.
  /^\/mod\/(quiz|forum)\/(view|index)\.php$/,
  /^\/mod\/page\/view\.php$/,
  /^\/grade\/report\/user\/index\.php$/,
];

/** Parámetros que nunca se envían: en Moodle activan acciones o vistas de edición. */
export const FORBIDDEN_QUERY_PARAMS: readonly string[] = [
  "action", "edit", "sesskey", "delete", "confirm", "hide", "show", "move", "add", "duplicate", "switchrole",
];
