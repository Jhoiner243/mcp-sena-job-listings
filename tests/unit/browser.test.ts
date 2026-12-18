import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findBrowser, systemCandidates } from "../../src/connectors/zajuna/browser-locator.ts";

describe("selección de navegador", () => {
  it("prefiere Chrome, luego Edge, y cubre cada sistema", () => {
    expect(systemCandidates("darwin")[0]?.name).toBe("Google Chrome");
    expect(systemCandidates("win32", { PROGRAMFILES: "C:\\Program Files" }).map((c) => c.name)).toEqual(["Google Chrome", "Microsoft Edge", "Brave"]);
    expect(systemCandidates("linux").some((c) => c.path === "/usr/bin/chromium")).toBe(true);
  });
  it("acepta una ruta propia existente", async () => {
    const f = join(mkdtempSync(join(tmpdir(), "sena-br-")), "browser");
    writeFileSync(f, "");
    expect(await findBrowser({ browser: f })).toMatchObject({ source: "custom", executablePath: f });
  });
  it("rechaza rutas relativas o inexistentes", async () => {
    await expect(findBrowser({ browser: "chrome" })).rejects.toMatchObject({ code: "CONFIG" });
    await expect(findBrowser({ browser: "/no/existe/navegador" })).rejects.toMatchObject({ code: "CONFIG" });
  });
});
