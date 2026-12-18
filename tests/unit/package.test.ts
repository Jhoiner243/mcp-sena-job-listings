import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PACKAGE_NAME, SERVER_VERSION } from "../../src/config/constants.ts";

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

describe("paquete npm", () => {
  it("la versión y el nombre del código coinciden con package.json", () => {
    expect(SERVER_VERSION).toBe(pkg.version);
    expect(PACKAGE_NAME).toBe(pkg.name);
  });
  it("no es privado, publica solo lo necesario y expone un único binario", () => {
    expect(pkg.private).toBeUndefined();
    expect(pkg.files).toEqual(["dist", "docs", "LICENSE", "README.md"]);
    expect(pkg.bin).toEqual({ "sena-mcp": "dist/cli.js" });
  });
});
