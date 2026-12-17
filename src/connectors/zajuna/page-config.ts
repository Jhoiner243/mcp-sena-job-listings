/** Lee los datos de sesión que Moodle publica en cada página (`M.cfg`). */
export interface PageConfig {
  sesskey: string | null;
  userId: string | null;
}

export function readPageConfig(html: string): PageConfig {
  const sesskey = /"sesskey"\s*:\s*"([A-Za-z0-9]+)"/.exec(html)?.[1] ?? null;
  const userId =
    /"userId"\s*:\s*"?([1-9]\d*)"?/.exec(html)?.[1] ??
    /data-user-?id="([1-9]\d*)"/.exec(html)?.[1] ??
    /\/user\/profile\.php\?id=([1-9]\d*)/.exec(html)?.[1] ??
    null;
  return { sesskey, userId };
}
