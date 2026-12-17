import { describe, expect, it } from "vitest";
import { inferTrainingGroup } from "../../src/domain/course.ts";
import { inferPhase, parseEvidenceCode } from "../../src/domain/evidence.ts";
import { parseAssignIndex, parseCoursePage, parseCourseState, parseDetail, parseGradeReport } from "../../src/connectors/zajuna/parser.ts";
import { statusFromText } from "../../src/connectors/zajuna/selectors.ts";
import { ParserDriftError } from "../../src/utils/errors.ts";

const tz = "America/Bogota";

describe("códigos académicos", () => {
  it("separa evidencia y competencia", () => expect(parseEvidenceCode("Informe. GA4-220501095-AA2-EV02.")).toEqual({ code: "GA4-220501095-AA2-EV02", competenceCode: "220501095" }));
  it("acepta el código sin EV y el corto de inducción", () => {
    expect(parseEvidenceCode("Actividad de aprendizaje GA10-220501097-AA13")?.code).toBe("GA10-220501097-AA13");
    expect(parseEvidenceCode("Infografía. AA1-EV01")).toEqual({ code: "AA1-EV01", competenceCode: null });
  });
  it("no inventa código", () => expect(parseEvidenceCode("Foro social")).toBeNull());
  it("la fase sale solo de una sección llamada «Fase»", () => {
    expect(inferPhase(["Fase 2. Planeación", "Guía"])?.value).toBe("Planeación");
    expect(inferPhase(["Evaluación de conocimientos"])).toBeNull();
  });
  it("reconoce la ficha", () => {
    expect(inferTrainingGroup("1234567")?.value).toBe("1234567");
    expect(inferTrainingGroup(null, "PROGRAMA (7654321)")?.value).toBe("7654321");
    expect(inferTrainingGroup("", "Inglés 2026")).toBeNull();
  });
});

describe("parsers: un cambio de estructura es un error, nunca una lista vacía", () => {
  it("curso, tareas, notas, detalle y estado", () => {
    expect(() => parseCoursePage("<html><body>otra cosa</body></html>", tz)).toThrow(ParserDriftError);
    expect(() => parseAssignIndex('<div id="region-main">Rediseño</div>', tz)).toThrow(ParserDriftError);
    expect(() => parseAssignIndex('<div id="region-main"><table class="generaltable"><tr><th>Nombre</th></tr></table></div>', tz)).toThrow(/estructura/);
    expect(() => parseGradeReport("<table></table>")).toThrow(ParserDriftError);
    expect(() => parseDetail('<div id="region-main"><div id="intro">x</div></div>', "assign", tz)).toThrow(ParserDriftError);
    expect(() => parseCourseState('{"section":1}')).toThrow(ParserDriftError);
    expect(() => parseCourseState("no es json")).toThrow(ParserDriftError);
  });
  it("una fecha ilegible no se convierte en «sin fecha»", () =>
    expect(() => parseCoursePage('<div id="region-main"><li id="module-1"><div data-region="activity-dates"><div><strong>Cierre:</strong> pronto</div></div></li></div>', tz)).toThrow(ParserDriftError));
  it("un enlace de calificación irreconocible no se ignora", () =>
    expect(() => parseGradeReport('<table class="user-grade"><tr><th class="column-itemname"><a href="/mod/quiz/nuevo.php?x=1">Q</a></th><td class="column-grade">A</td></tr></table>')).toThrow(ParserDriftError));
  it("acepta el aviso de curso sin tareas", () => expect(parseAssignIndex('<div id="region-main">No hay tareas en este curso</div>', tz)).toEqual([]));
  it("un estado con texto nuevo es unknown", () => {
    expect(statusFromText("En revisión especial")).toBe("unknown");
    expect(statusFromText("  Borrador  (no enviado) ")).toBe("draft");
  });
  it("un foro o cuestionario sin señales queda unknown", () => {
    expect(parseDetail('<div id="region-main"></div>', "forum", tz).submission.status).toBe("unknown");
    expect(parseDetail('<div id="region-main"></div>', "quiz", tz).submission.status).toBe("unknown");
  });
  it("una sección con ancestros en bucle no cuelga el análisis", () =>
    expect(parseCourseState({ section: [{ id: 1, number: 1, title: "a", parent: 2 }, { id: 2, number: 2, title: "b", parent: 1 }], cm: [{ id: 9, name: "x", sectionid: 1, module: "assign" }] })).toHaveLength(1));
});
