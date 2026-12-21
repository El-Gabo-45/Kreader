import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const html = readFileSync(path.join(ROOT, "index.html"), "utf8");

describe("index.html", () => {
  it("muestra solo el idioma en la etiqueta de OCR", () => {
    expect(html).not.toContain("PP-OCRv5 · Español y 31 idiomas latinos");
    expect(html).toMatch(/class="toolbar__ocr-language"[^>]*>\s*Español\s*</);
  });

  it("incluye el menú lateral con submenús de páginas y capítulos", () => {
    expect(html).toContain("toolbar__button--sidebar");
    expect(html).toContain("toolbar__popup--navigation");
    expect(html).toContain("toolbar__button--pages");
    expect(html).toContain("toolbar__button--chapters");
    expect(html).toContain("Chapter titles");
  });
});
