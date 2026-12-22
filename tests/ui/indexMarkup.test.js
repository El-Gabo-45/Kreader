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

  it("incluye el botón y la vista de biblioteca con todas sus secciones", () => {
    expect(html).toContain('class="content-area"');
    expect(html).toContain('id="library-btn"');
    expect(html).toContain('data-icon="library"');
    expect(html).toContain('aria-controls="library-view"');
    expect(html).toContain('id="library-view"');
    expect(html).toContain('id="library-add-folder"');
    expect(html).toContain('id="library-add-files"');
    expect(html).toContain('id="library-refresh"');
    expect(html).toContain('id="library-sources-btn"');
    expect(html).toContain('id="library-close"');
    expect(html).toContain('id="library-search-input"');
    expect(html).toContain('data-filter="all"');
    expect(html).toContain('data-filter="reading"');
    expect(html).toContain('data-filter="favorites"');
    expect(html).toContain('data-filter="collections"');
    expect(html).toContain('id="library-sort-select"');
    expect(html).toContain('id="library-sources-panel"');
    expect(html).toContain('id="library-collections-panel"');
    expect(html).toContain('id="library-continue"');
    expect(html).toContain('id="library-grid"');
    expect(html).toContain('id="library-empty"');
    expect(html).toContain('id="library-book-menu"');
    expect(html).toContain('id="library-drop-overlay"');
    expect(html).toContain('id="library-folder-input"');
    expect(html).toContain("webkitdirectory");
    expect(html).toContain('id="library-files-input"');
    expect(html).toContain(".cbz");
  });

  it("incluye el botón y el panel de diccionario", () => {
    expect(html).toContain('class="toolbar__button toolbar__button--dictionary"');
    expect(html).toContain('id="dictionary-btn"');
    expect(html).toContain('data-icon="dictionary"');
    expect(html).toContain('aria-controls="dictionary-panel"');
    expect(html).toContain('id="dictionary-panel"');
    expect(html).toContain('id="dictionary-import-btn"');
    expect(html).toContain('id="dictionary-file-input"');
    expect(html).toContain(".dict.dz");
    expect(html).toContain('id="dictionary-close"');
    expect(html).toContain('id="dictionary-search-form"');
    expect(html).toContain('id="dictionary-search-input"');
    expect(html).toContain('id="dictionary-status"');
    expect(html).toContain('id="dictionary-results"');
    expect(html).toContain('id="dictionary-installed"');
    expect(html).toContain(".zip,.json,.csv,.tsv,.txt,.ifo,.idx,.dict,.dict.dz");
  });

  it("carga los estilos del diccionario desde main.css", () => {
    const css = readFileSync(path.join(ROOT, "styles/main.css"), "utf8");
    expect(css).toContain('@import "./components/dictionary.css";');
    const dictionaryCss = readFileSync(path.join(ROOT, "styles/components/dictionary.css"), "utf8");
    expect(dictionaryCss).toContain(".dictionary-panel");
    expect(dictionaryCss).toContain(".dictionary-entry");
    expect(dictionaryCss).toContain(".dictionary-installed");
    expect(dictionaryCss).toContain("@media (max-width: 820px)");
    expect(dictionaryCss).toContain("prefers-reduced-motion");
  });

  it("carga los estilos de la biblioteca desde main.css", () => {
    const css = readFileSync(path.join(ROOT, "styles/main.css"), "utf8");
    expect(css).toContain('@import "./components/library.css";');
    const libraryCss = readFileSync(path.join(ROOT, "styles/components/library.css"), "utf8");
    expect(libraryCss).toContain(".library-view");
    expect(libraryCss).toContain(".library-grid");
    expect(libraryCss).toContain(".library-card");
    expect(libraryCss).toContain("@media (max-width: 760px)");
    expect(libraryCss).toContain("prefers-reduced-motion");
  });
});
