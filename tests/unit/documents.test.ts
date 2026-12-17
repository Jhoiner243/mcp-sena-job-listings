import { describe, expect, it } from "vitest";
import { extractEvidenceSection, parseGuideHeader } from "../../src/connectors/zajuna/document-parser.ts";
import { parseDocuments } from "../../src/connectors/zajuna/parser.ts";

describe("documentos del SENA", () => {
  const body = "• Evidencia GA4-220501095-AA2-EV01. Taller.\nPaso uno\nEspacio: Taller. GA4-220501095-\nAA2-EV01.\n• Evidencia GA4-220501095-AA2-\nEV02. Informe.\nPaso dos\nGFPI-F-135 V02\nPaso tres\n3.1 Actividad de aprendizaje GA4-220501095-AA3\nOtra actividad";
  it("recorta el apartado exacto aunque el código esté partido entre líneas", () => {
    expect(extractEvidenceSection(body, "GA4-220501095-AA2-EV01")).toMatch(/Paso uno[\s\S]*AA2-EV01\.$/);
    const two = extractEvidenceSection(body, "GA4-220501095-AA2-EV02")!;
    expect(two).toContain("Paso tres");
    expect(two).not.toMatch(/GFPI|Otra actividad/);
  });
  it("devuelve null si la evidencia no está", () => expect(extractEvidenceSection(body, "GA4-220501095-AA9-EV01")).toBeNull());
  it("acepta «código. nombre» sin confundir resultados con competencias", () => {
    const h = parseGuideHeader("1. IDENTIFICACIÓN DE LA GUÍA\n• Competencia:\no 240201530. Inducción.\n• Resultados de aprendizaje a alcanzar:\no 240201530-01. Apropiar la identidad.\no 240201530-02. Analizar los componentes\ndel proceso.\n• Duración de la guía: 48 horas.\n2. PRESENTACIÓN\n")!;
    expect(h.competences).toEqual([{ code: "240201530", name: "Inducción." }]);
    expect(h.learningOutcomes).toEqual([{ code: "240201530-01", name: "Apropiar la identidad." }, { code: "240201530-02", name: "Analizar los componentes del proceso." }]);
  });
  it("otro formato de documento da null", () => expect(parseGuideHeader("Texto cualquiera")).toBeNull());
  it("ignora enlaces externos y archivos que no son PDF", () =>
    expect(parseDocuments(`<div id="region-main"><a href="https://evil.example/Repositorio/a.pdf">a</a><a href="/Repositorio/b.exe">b</a><a href="javascript:alert(1)">c</a><a href="/Repositorio/d.pdf">D</a></div>`, "https://zajuna.sena.edu.co/zajuna")).toEqual([{ title: "D", url: "https://zajuna.sena.edu.co/Repositorio/d.pdf" }]));
});
