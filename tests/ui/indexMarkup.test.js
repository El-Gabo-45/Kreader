import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const html = readFileSync(path.join(ROOT, "index.html"), "utf8");

describe("index.html", () => {
  it("muestra el idioma OCR oculto hasta activar OCR y aclara que no es solo español", () => {
    expect(html).not.toContain("PP-OCRv5 · Español y 31 idiomas latinos");
    const ocrLabel = html.match(/<span\s+class="toolbar__ocr-language"[\s\S]*?<\/span>/)?.[0];
    expect(ocrLabel).toBeDefined();
    expect(ocrLabel).toContain("hidden");
    expect(ocrLabel).toContain("Español y 31 idiomas latinos");
  });

  it("incluye el menú lateral con submenús de páginas y capítulos", () => {
    expect(html).toContain("toolbar__button--sidebar");
    expect(html).toContain("toolbar__popup--navigation");
    expect(html).toContain("toolbar__button--pages");
    expect(html).toContain("toolbar__button--chapters");
    expect(html).toContain("Chapter titles");
  });
});
