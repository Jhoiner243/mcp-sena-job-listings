import { ALLOWED_GET_PATHS, FORBIDDEN_QUERY_PARAMS } from "../config/constants.ts";
import { AppError } from "../utils/errors.ts";

/** Evita SSRF y acciones de escritura: mismo origen, rutas conocidas y sin parámetros de acción. */
export class UrlGuard {
  private readonly base: URL;
  constructor(baseUrl: string) {
    this.base = new URL(baseUrl);
  }

  private parse(input: string | URL): URL {
    try {
      return new URL(input, `${this.base.href.replace(/\/$/, "")}/`);
    } catch {
      throw this.blocked("URL no válida");
    }
  }

  private blocked(reason: string): AppError {
    return new AppError("BLOCKED_URL", "El conector bloqueó una dirección que no corresponde a una página de consulta de Zajuna.", reason);
  }

  isOwn(input: string | URL): boolean {
    try {
      const url = this.parse(input);
      return url.origin === this.base.origin && !url.username && !url.password &&
        (url.pathname === this.base.pathname || url.pathname.startsWith(`${this.base.pathname}/`));
    } catch {
      return false;
    }
  }

  /** Documentos públicos del SENA: solo PDF del Repositorio del mismo sitio. */
  assertDocument(input: string | URL): URL {
    const url = this.parse(input);
    if (url.origin !== this.base.origin || url.username || url.password) throw this.blocked(`origen no permitido: ${url.origin}`);
    if (!/^\/Repositorio\/.+\.pdf$/i.test(url.pathname) || /%2f|%5c/i.test(url.pathname)) throw this.blocked(`documento no permitido: ${url.pathname}`);
    url.hash = url.search = "";
    return url;
  }

  assertReadable(input: string | URL): URL {
    const url = this.parse(input);
    if (!this.isOwn(url)) throw this.blocked(`origen no permitido: ${url.origin}`);
    const path = url.pathname.slice(this.base.pathname.length);
    if (!ALLOWED_GET_PATHS.some((p) => p.test(path))) throw this.blocked(`ruta no permitida: ${path}`);
    for (const key of url.searchParams.keys()) {
      if (FORBIDDEN_QUERY_PARAMS.includes(key.toLowerCase())) throw this.blocked(`parámetro no permitido: ${key}`);
    }
    url.hash = "";
    return url;
  }
}
