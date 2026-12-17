/**
 * Moodle simulado. Reproduce la ESTRUCTURA observada en Zajuna el 2026-12-17; todos los datos son inventados.
 * Que una prueba pase aquí no demuestra que Zajuna siga igual: para eso está tests/e2e/real-account.ts.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeModule {
  id: number;
  name: string;
  module: string;
  section: number;
  open?: string;
  due?: string;
  /** Texto de la columna «Entrega» (assign) o del intento (quiz). */
  status?: string;
  grade?: string;
  feedback?: string;
  intro?: string;
  attempt?: number;
  modified?: string;
  extension?: string;
  inGradebook?: boolean;
}
export interface FakeSection { number: number; title: string; parent?: number }
export interface FakeCourse { id: number; fullname: string; idnumber: string; sections: FakeSection[]; modules: FakeModule[] }

export interface FakeUser { id: number; session: string; sesskey: string; courses: FakeCourse[]; events?: { cmid: number; module: string; time: number; type?: string }[] }

/** PDF mínimo válido con una línea de texto por renglón. */
export function pdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, "\\$&").replace(/•/g, "\x95");
  const stream = `BT /F1 10 Tf 14 TL 40 800 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj${o}endobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

const page = (u: FakeUser, body: string) =>
  `<!DOCTYPE html><html lang="es"><head><script>M.cfg = {"wwwroot":"x","sesskey":"${u.sesskey}","userId":${u.id}};</script></head><body><div id="region-main">${body}</div></body></html>`;
const dates = (m: FakeModule) =>
  m.open || m.due
    ? `<div data-region="activity-dates">${m.open ? `<div><strong>Apertura:</strong> ${m.open}</div>` : ""}${m.due ? `<div><strong>${m.module === "forum" ? "Vencimiento" : "Cierre"}:</strong> ${m.due}</div>` : ""}</div>`
    : "";

export class FakeMoodle {
  users: FakeUser[] = [];
  requests: { method: string; path: string }[] = [];
  /** Permite alterar una respuesta concreta: devuelve true si ya respondió. */
  intercept: ((req: IncomingMessage, res: ServerResponse, url: URL) => boolean) | null = null;
  /** PDF públicos por ruta, y las cookies con que se pidieron (debería ser siempre undefined). */
  documents = new Map<string, Buffer>();
  documentCookies: (string | undefined)[] = [];
  private server = createServer((req, res) => this.handle(req, res));
  baseUrl = "";

  async start(): Promise<void> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/zajuna`;
  }
  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((r) => this.server.close(r));
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url!, this.baseUrl);
    const path = url.pathname.replace(/^\/zajuna/, "");
    this.requests.push({ method: req.method!, path });
    if (this.intercept?.(req, res, url)) return;
    const session = /MoodleSessionfake=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
    const user = this.users.find((u) => u.session === session);
    const html = (body: string) => res.setHeader("content-type", "text/html; charset=utf-8").end(body);
    const json = (body: unknown) => res.setHeader("content-type", "application/json").end(JSON.stringify(body));

    if (path === "/lib/ajax/service.php") {
      let raw = "";
      req.on("data", (c) => (raw += c)).on("end", () => {
        if (!user || url.searchParams.get("sesskey") !== user.sesskey) return json([{ error: true, exception: { errorcode: "servicerequireslogin" } }]);
        const [{ methodname, args }] = JSON.parse(raw);
        json([this.ajax(user, methodname, args)]);
      });
      return;
    }
    const doc = this.documents.get(url.pathname);
    if (doc) {
      this.documentCookies.push(req.headers.cookie);
      return void res.setHeader("content-type", "application/pdf").end(doc);
    }
    if (!user) return void res.writeHead(303, { location: `${this.baseUrl}/login/index.php` }).end();
    const id = Number(url.searchParams.get("id"));
    const course = user.courses.find((c) => c.id === id);
    const mod = user.courses.flatMap((c) => c.modules).find((m) => m.id === id);
    const denied = () => void res.writeHead(404).end(page(user, "No disponible"));
    switch (path) {
      case "/my/": return void html(page(user, "Área personal"));
      case "/course/view.php": return course ? void html(page(user, this.coursePage(course))) : denied();
      case "/mod/assign/index.php": return course ? void html(page(user, this.assignIndex(course))) : denied();
      case "/grade/report/user/index.php": return course ? void html(page(user, this.grades(course))) : denied();
      case "/mod/page/view.php":
      case "/mod/assign/view.php":
      case "/mod/quiz/view.php":
      case "/mod/forum/view.php": return mod ? void html(page(user, this.view(mod))) : denied();
      default: return denied();
    }
  }

  private ajax(u: FakeUser, fn: string, args: any): unknown {
    if (fn === "core_course_get_enrolled_courses_by_timeline_classification") {
      const list = u.courses.slice(args.offset, args.limit ? args.offset + args.limit : undefined);
      return { error: false, data: { nextoffset: args.offset + list.length, courses: list.map((c) => ({ id: c.id, fullname: c.fullname, shortname: `P_1_V_${c.idnumber}`, idnumber: c.idnumber, startdate: 1765256400, enddate: 0, hidden: false, hasprogress: false, progress: 0, coursecategory: "Titulada" })) } };
    }
    if (fn === "core_calendar_get_action_events_by_timesort") {
      const all = (u.events ?? []).map((e, i) => ({ id: i + 1, modulename: e.module, eventtype: e.type ?? "due", timesort: e.time, url: `${this.baseUrl}/mod/${e.module}/view.php?id=${e.cmid}` }));
      return { error: false, data: { events: all.filter((e) => e.id > (args.aftereventid ?? 0)).slice(0, args.limitnum) } };
    }
    if (fn === "core_session_time_remaining") return { error: false, data: { userid: u.id, timeremaining: 1799 } };
    if (fn === "core_courseformat_get_state") {
      const c = u.courses.find((x) => x.id === args.courseid);
      if (!c) return { error: true, exception: { errorcode: "requireloginerror" } };
      return { error: false, data: JSON.stringify({
        course: { id: String(c.id) },
        section: c.sections.map((s) => ({ id: `9${s.number}`, number: s.number, section: s.number, title: s.title, parent: s.parent ?? 0, visible: true })),
        cm: c.modules.map((m) => ({ id: String(m.id), name: m.name, sectionid: `9${m.section}`, module: m.module, uservisible: true, url: `${this.baseUrl}/mod/${m.module}/view.php?id=${m.id}` })),
      }) };
    }
    return { error: true, exception: { errorcode: "servicenotavailable" } };
  }

  private shown(c: FakeCourse, m: FakeModule): boolean {
    let s = c.sections.find((x) => x.number === m.section);
    while (s?.parent) s = c.sections.find((x) => x.number === s!.parent);
    return s !== undefined;
  }
  private coursePage(c: FakeCourse): string {
    return `<ul>${c.modules.filter((m) => this.shown(c, m)).map((m) => `<li id="module-${m.id}" class="activity">${m.name}${dates(m)}</li>`).join("")}</ul>`;
  }
  private assignIndex(c: FakeCourse): string {
    const rows = c.modules.filter((m) => m.module === "assign");
    if (!rows.length) return "No hay tareas en este curso";
    return `<table class="generaltable"><tr><th>Sección</th><th>actividad de aprendizajes</th><th>Fecha de entrega</th><th>Entrega</th><th>Calificación</th></tr>${rows
      .map((m) => `<tr><td></td><td><a href="${this.baseUrl}/mod/assign/view.php?id=${m.id}">${m.name}</a></td><td>${m.due ?? "-"}</td><td>${m.status ?? "No entregado"}</td><td>${m.grade ?? "-"}</td></tr>`).join("<tr></tr>")}</table>`;
  }
  private grades(c: FakeCourse): string {
    return `<table class="generaltable user-grade"><thead><tr><th>Ítem</th></tr></thead><tbody>${c.modules.filter((m) => m.inGradebook !== false && ["assign", "quiz", "forum"].includes(m.module)).map((m) =>
      `<tr><th class="column-itemname"><a href="${this.baseUrl}/mod/${m.module}/${m.module === "quiz" ? "grade" : "view"}.php?id=${m.id}&amp;itemnumber=0">${m.name}</a></th><td class="column-lettergrade">${m.grade ?? "-"}</td><td class="column-feedback">${m.feedback ?? ""}</td></tr>`).join("")}</tbody></table>`;
  }
  private view(m: FakeModule): string {
    const head = `${dates(m)}<div id="intro">${m.intro ?? `<p>${m.name}</p>`}</div>`;
    if (m.module === "quiz") {
      return `${head}<div class="quizinfo"><p>Intentos permitidos: 2</p></div>${m.status ? `<table class="generaltable quizattemptsummary"><tbody><tr><td>1</td><td>${m.status}<span class="statedetails">Enviado: ${m.modified ?? ""}</span></td><td></td></tr></tbody></table>` : ""}`;
    }
    if (m.module === "forum" || m.module === "page") return head;
    const none = !m.status || m.status === "No entregado" || m.status === "Sin entrega";
    const rows: [string, string][] = [
      ["Número del intento", `Este es el intento ${m.attempt ?? 1} ( 3 intentos permitidos ).`],
      ["Estado de la entrega", none ? "Todavía no se han realizado envíos" : m.status!],
      ...(m.extension ? [["Ampliar plazo", m.extension] as [string, string]] : []),
      ["Última modificación", m.modified ?? "-"],
    ];
    return `${head}<div class="submissionstatustable"><table class="generaltable">${rows.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join("")}</table></div>`;
  }
}

export const sampleCourse = (): FakeCourse => ({
  id: 501,
  fullname: "PROGRAMA DE PRUEBA. (1234567) ",
  idnumber: "1234567",
  sections: [
    { number: 1, title: "Fase 1. Análisis" },
    { number: 2, title: "Actividad de aprendizaje GA1-220501092-AA1", parent: 1 },
    { number: 3, title: "Fase 2. Planeación" },
    { number: 4, title: "Actividad de aprendizaje GA4-220501095-AA2", parent: 3 },
    // La sección 50 no se envía: así oculta Zajuna las fases que aún no abre.
    { number: 51, title: "Actividad de aprendizaje GA6-220501096-AA1", parent: 50 },
  ],
  modules: [
    { id: 1001, module: "assign", section: 2, name: "Infografía. GA1-220501092-AA1-EV01.", due: "lunes, 16 de marzo de 2026, 23:59", status: "Enviado para calificar", grade: "A", feedback: "Buen trabajo", modified: "lunes, 9 de marzo de 2026, 11:11" },
    { id: 1002, module: "assign", section: 2, name: "Mapa de procesos. GA1-220501092-AA1-EV02.", due: "lunes, 16 de marzo de 2026, 23:59", status: "No entregado" },
    { id: 1003, module: "assign", section: 4, name: "Informe de entregables. GA4-220501095-AA2-EV01.", due: "viernes, 18 de diciembre de 2026, 23:59", status: "No entregado", intro: "<p>Elaborar el <b>informe</b></p><ul><li>Portada</li></ul>" },
    { id: 1004, module: "assign", section: 4, name: "Prototipo. GA4-220501095-AA2-EV02.", status: "No entregado" },
    { id: 1005, module: "assign", section: 4, name: "Taller. GA4-220501095-AA2-EV03.", due: "domingo, 20 de diciembre de 2026, 23:59", status: "Borrador (no enviado)" },
    { id: 1006, module: "assign", section: 4, name: "Video. GA4-220501095-AA2-EV04.", due: "lunes, 7 de diciembre de 2026, 23:59", status: "Reabierto", grade: "D", attempt: 2 },
    { id: 1007, module: "assign", section: 4, name: "Diagrama. GA4-220501095-AA2-EV05.", due: "martes, 15 de diciembre de 2026, 23:59", status: "Enviado para calificar" },
    { id: 1008, module: "quiz", section: 4, name: "Cuestionario. GA4-220501095-AA2-EV06.", due: "jueves, 17 de diciembre de 2026, 23:59" },
    { id: 1009, module: "quiz", section: 2, name: "Cuestionario. GA1-220501092-AA1-EV03.", due: "lunes, 16 de marzo de 2026, 23:59", status: "Finalizado", grade: "A", modified: "lunes, 9 de marzo de 2026, 20:19" },
    { id: 1010, module: "forum", section: 2, name: "Foro temático. GA1-220501092-AA1-EV04.", due: "lunes, 16 de marzo de 2026, 23:59" },
    { id: 1011, module: "forum", section: 2, name: "Foro social", inGradebook: false },
    { id: 1012, module: "page", section: 4, name: "Guía de aprendizaje 4" },
    { id: 1013, module: "assign", section: 51, name: "Modelo de datos. GA6-220501096-AA1-EV01.", status: "Sin entrega" },
  ],
});
