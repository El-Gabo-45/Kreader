import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import { readCssWithImports, readIndexHtml } from "../helpers.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const html = readIndexHtml(ROOT);

describe("index.html", () => {
  it("define una CSP que bloquea scripts inline en EPUB y admite los runtimes locales", () => {
    const policy = html.match(
      /http-equiv="Content-Security-Policy"[\s\S]*?content="([^"]+)"/i,
    )?.[1];
    expect(policy).toBeDefined();
    const scriptPolicy = policy.match(/script-src ([^;]+)/)?.[1] || "";
    expect(scriptPolicy).toContain("'self'");
    expect(scriptPolicy).toContain("'unsafe-eval'");
    expect(scriptPolicy).toContain("'wasm-unsafe-eval'");
    expect(scriptPolicy).not.toContain("'unsafe-inline'");
    expect(policy).toContain("worker-src 'self' blob:");
    expect(policy).toContain("style-src 'self' 'unsafe-inline' blob:");
    expect(policy).toContain("frame-src 'self' blob:");
    expect(policy).not.toContain("script-src 'self' blob:");
    expect(policy).toContain("object-src 'none'");
  });

  it("muestra el idioma OCR oculto hasta activar OCR y aclara que no es solo español", () => {
    expect(html).not.toContain("PP-OCRv5 · Español y 31 idiomas latinos");
    const ocrLabel = html.match(/<span\s+class="toolbar__ocr-language"[\s\S]*?<\/span>/)?.[0];
    expect(ocrLabel).toBeDefined();
    expect(ocrLabel).toContain("hidden");
    expect(ocrLabel).toContain("Japonés, chino, inglés y 46 idiomas latinos");
  });

  it("incluye el menú lateral con submenús de páginas y capítulos", () => {
    expect(html).toContain("toolbar__button--sidebar");
    expect(html).toContain("toolbar__popup--navigation");
    expect(html).toContain("toolbar__button--pages");
    expect(html).toContain("toolbar__button--chapters");
    expect(html).toContain("Títulos de capítulos");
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
    const dictionaryCss = readCssWithImports("styles/components/dictionary.css", ROOT);
    expect(dictionaryCss).toContain(".dictionary-panel");
    expect(dictionaryCss).toContain(".dictionary-entry");
    expect(dictionaryCss).toContain(".dictionary-installed");
    expect(dictionaryCss).toContain("@media (max-width: 820px)");
    expect(dictionaryCss).toContain("prefers-reduced-motion");
  });

  it("incluye el botón y el panel de lectura en voz alta", () => {
    expect(html).toContain('class="toolbar__button toolbar__button--tts"');
    expect(html).toContain('id="tts-btn"');
    expect(html).toContain('aria-controls="tts-panel"');
    expect(html).toContain('id="tts-panel"');
    expect(html).toContain('aria-labelledby="tts-title"');
    expect(html).toContain('id="tts-close"');
    expect(html).toContain('id="tts-play-btn"');
    expect(html).toContain('id="tts-pause-btn"');
    expect(html).toContain('id="tts-resume-btn"');
    expect(html).toContain('id="tts-stop-btn"');
    expect(html).toContain('id="tts-language-select"');
    expect(html).toContain('id="tts-voice-select"');
    expect(html).toContain('id="tts-engine-select"');
    expect(html).toContain('id="tts-speed-input"');
    expect(html).toContain('id="tts-speed-output"');
    expect(html).toContain('id="tts-download-btn"');
    expect(html).toContain('id="tts-clear-cache-btn"');
    expect(html).toContain('id="tts-source-label"');
    expect(html).toContain('id="tts-status"');
  });

  it("carga los estilos del TTS desde main.css", () => {
    const css = readFileSync(path.join(ROOT, "styles/main.css"), "utf8");
    expect(css).toContain('@import "./components/tts.css";');
    const ttsCss = readFileSync(path.join(ROOT, "styles/components/tts.css"), "utf8");
    expect(ttsCss).toContain(".tts-panel");
    expect(ttsCss).toContain(".tts-button");
    expect(ttsCss).toContain(".tts-card");
    expect(ttsCss).toContain("@media (max-width: 820px)");
    expect(ttsCss).toContain("prefers-reduced-motion");
  });

  it("carga los estilos de la biblioteca desde main.css", () => {
    const css = readFileSync(path.join(ROOT, "styles/main.css"), "utf8");
    expect(css).toContain('@import "./components/library.css";');
    const libraryCss = readCssWithImports("styles/components/library.css", ROOT);
    expect(libraryCss).toContain(".library-view");
    expect(libraryCss).toContain(".library-grid");
    expect(libraryCss).toContain(".library-card");
    expect(libraryCss).toContain("@media (max-width: 760px)");
    expect(libraryCss).toContain("prefers-reduced-motion");
  });

  it("incluye el panel de ajustes con apariencia, lectura, backup y sincronización", () => {
    expect(html).toContain('class="toolbar__button toolbar__button--settings"');
    expect(html).toContain('id="settings-btn"');
    expect(html).toContain('aria-controls="settings-panel"');
    expect(html).toContain('id="settings-panel"');
    expect(html).toContain('id="settings-close"');
    expect(html).toContain('id="settings-theme-select"');
    expect(html).toContain('id="settings-accent-swatches"');
    expect(html).toContain('id="settings-accent-input"');
    expect(html).toContain('id="settings-accent-reset"');
    expect(html).toContain('id="settings-pdf-scale"');
    expect(html).toContain('id="settings-epub-font"');
    expect(html).toContain('id="settings-backup-export"');
    expect(html).toContain('id="settings-backup-import-btn"');
    expect(html).toContain('id="settings-backup-file-input"');
    expect(html).toContain('id="settings-backup-status"');
    expect(html).toContain('id="settings-sync-enabled"');
    expect(html).toContain('id="settings-sync-now"');
    expect(html).toContain('id="settings-sync-status"');
  });

  it("incluye el panel OPDS dentro de la biblioteca", () => {
    expect(html).toContain('id="library-opds-btn"');
    expect(html).toContain('aria-controls="library-opds-panel"');
    expect(html).toContain('id="library-opds-panel"');
    expect(html).toContain('id="opds-panel-close"');
    expect(html).toContain('id="opds-catalog-form"');
    expect(html).toContain('id="opds-catalog-name"');
    expect(html).toContain('id="opds-catalog-url"');
    expect(html).toContain('id="opds-catalog-file-btn"');
    expect(html).toContain('id="opds-catalog-file-input"');
    expect(html).toContain('id="opds-status"');
    expect(html).toContain('id="opds-catalogs"');
    expect(html).toContain('id="opds-feed"');
    expect(html).toContain('id="opds-feed-title"');
    expect(html).toContain('id="opds-feed-back"');
    expect(html).toContain('id="opds-entries"');
  });

  it("carga los estilos de ajustes y OPDS desde main.css", () => {
    const css = readFileSync(path.join(ROOT, "styles/main.css"), "utf8");
    expect(css).toContain('@import "./components/settings.css";');
    expect(css).toContain('@import "./components/opds.css";');
    const settingsCss = readFileSync(path.join(ROOT, "styles/components/settings.css"), "utf8");
    expect(settingsCss).toContain(".settings-panel");
    expect(settingsCss).toContain(".settings-swatch");
    expect(settingsCss).toContain(".settings-range");
    expect(settingsCss).toContain("@media (max-width: 640px)");
    expect(settingsCss).toContain("prefers-reduced-motion");
    const opdsCss = readFileSync(path.join(ROOT, "styles/components/opds.css"), "utf8");
    expect(opdsCss).toContain(".library-opds-panel");
    expect(opdsCss).toContain(".opds-catalog-form");
    expect(opdsCss).toContain(".opds-entry");
    expect(opdsCss).toContain("@media (max-width: 760px)");
    expect(opdsCss).toContain("prefers-reduced-motion");
  });
});
