/** Compila src/cli.ts a dist/cli.js para Node. Todo lo que está en «dependencies» queda externo; lo demás se incluye. */
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
rmSync("dist", { recursive: true, force: true });
const result = await Bun.build({ entrypoints: ["src/cli.ts"], outdir: "dist", target: "node", external: Object.keys(pkg.dependencies) });
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
// Las dependencias incluidas (undici, vía cheerio) guardan su __filename absoluto: no debe publicarse la ruta de quien compila.
const out = "dist/cli.js";
const root = `${process.cwd()}/`;
const code = readFileSync(out, "utf8").replaceAll(root, "");
if (code.includes(root) || /\/Users\/|\/home\/|[A-Z]:\\\\Users\\\\/.test(code)) throw new Error("dist/cli.js contiene rutas locales");
writeFileSync(out, code);
chmodSync(out, 0o755);
console.log(`dist/cli.js ${(code.length / 1e6).toFixed(2)} MB`);
