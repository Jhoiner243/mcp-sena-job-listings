import { cleanText } from "../../security/untrusted.ts";

/** Une códigos que el PDF parte entre líneas y quita el pie de página del formato. */
export function tidyPdfText(text: string): string {
  return text
    .replace(/^GFPI-F-\d+\s+V\d+\s*$/gm, "")
    .replace(/(GA\d{1,2}-)\s+(\d{6,12})/g, "$1$2")
    .replace(/(\d{6,12}-)\s+(AA\d)/g, "$1$2")
    .replace(/(AA\d{1,2}-)\s+(EV\d)/g, "$1$2")
    .replace(/\n{2,}/g, "\n");
}

/** Apartado «Evidencia GAx-…-EVyy. …» de una guía, hasta la siguiente evidencia o actividad. */
export function extractEvidenceSection(guideText: string, code: string): string | null {
  const text = tidyPdfText(guideText);
  const heading = /^[\s•●o-]*Evidencia\s+(GA\d{1,2}-\d{6,12}-AA\d{1,2}-EV\d{1,2})\b/gm;
  const starts = [...text.matchAll(heading)];
  const i = starts.findIndex((m) => m[1] === code);
  if (i < 0) return null;
  const from = starts[i]!.index;
  const rest = text.slice(from + starts[i]![0].length);
  const stops = [
    (starts[i + 1]?.index ?? Infinity) - from - starts[i]![0].length,
    rest.search(/^[\s•●o\d.-]*Actividad(?:es)? de aprendizaje\s+GA\d/m),
    rest.search(/^\s*\d+\.\s+[A-ZÁÉÍÓÚÑ ]{8,}$/m),
  ].filter((n) => n >= 0 && Number.isFinite(n));
  return text.slice(from, stops.length ? from + starts[i]![0].length + Math.min(...stops) : undefined).trim().slice(0, 8_000);
}

export interface GuideHeader {
  programCode: string | null;
  projectName: string | null;
  phase: string | null;
  competences: { code: string; name: string }[];
  learningOutcomes: { code: string; name: string }[];
}

/** Lee la sección 1 del formato oficial de guía. Devuelve null si el documento no lo sigue. */
export function parseGuideHeader(guideText: string): GuideHeader | null {
  const text = tidyPdfText(guideText);
  const end = text.search(/^\s*2\.\s+PRESENTACI[OÓ]N/m);
  if (end < 0 || !/IDENTIFICACI[OÓ]N DE LA GU[IÍ]A/i.test(text.slice(0, end))) return null;
  const head = text.slice(0, end);
  const field = (label: RegExp) => {
    const m = new RegExp(`${label.source}[^:\\n]*:\\s*([\\s\\S]*?)(?=\\n\\s*[•●]|$)`, "i").exec(head);
    return m ? cleanText(m[1]!).replace(/\.$/, "") || null : null;
  };
  // Las guías usan «código - nombre» y las de inducción «código. nombre».
  const entries = [...head.matchAll(/^\s*o\s+(\d{8,9}(?:-\d{2})?)\s*[-–.]\s+([\s\S]*?)(?=\n\s*o\s+\d|\n\s*[•●]|\n[^\n]{3,20}:\s*(?:\n|$)|$(?![\s\S]))/gm)].map((m) => ({ code: m[1]!, name: cleanText(m[2]!) }));
  return {
    programCode: field(/C[oó]digo del programa/),
    projectName: field(/Nombre del proyecto/),
    phase: field(/Fase del proyecto/),
    competences: entries.filter((e) => !e.code.includes("-")),
    learningOutcomes: entries.filter((e) => e.code.includes("-")),
  };
}
