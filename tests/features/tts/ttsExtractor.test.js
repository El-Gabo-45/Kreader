import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import {
  captureTtsSource,
  extractEpubSectionText,
  extractHtmlText,
  extractPdfPageText,
  getEpubSelectionText,
  getSelectionText,
  joinPdfTextItems,
} from "../../../features/tts/ttsExtractor.js";

describe("ttsExtractor", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("extrae texto HTML por bloques ignorando scripts, estilos y SVG", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <style>.oculto { color: red }</style>
      <script>alert(1)</script>
      <svg><text>No leer</text></svg>
      <h1>Título</h1>
      <p>Primer <strong>párrafo</strong> con <em>énfasis</em>.</p>
      <p>Segundo<br />párrafo.</p>
    `;
    const text = extractHtmlText(container);
    expect(text).toContain("Título");
    expect(text).toContain("Primer párrafo con énfasis.");
    expect(text).toContain("Segundo\npárrafo.");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("No leer");
    expect(extractHtmlText(null)).toBe("");
  });

  it("une elementos de texto de PDF respetando espacios y saltos de línea", () => {
    const text = joinPdfTextItems([
      { str: "Hola", hasEOL: false },
      { str: "mundo", hasEOL: false },
      { str: ".", hasEOL: true },
      { str: "Segunda línea", hasEOL: true },
      { str: "con\nsalto interno", hasEOL: false },
      { str: ", fin", hasEOL: true },
    ]);
    expect(text).toBe("Hola mundo.\nSegunda línea\ncon\nsalto interno, fin");
    expect(joinPdfTextItems(null)).toBe("");
    expect(joinPdfTextItems([{}, { str: "" }])).toBe("");
  });

  it("extrae el texto de una página PDF concreta y limita el número de página", async () => {
    const pages = {
      1: [{ str: "Página uno." }],
      2: [{ str: "Página dos." }],
      3: [{ str: "Página tres." }],
    };
    const getPage = vi.fn(async (number) => ({
      getTextContent: async () => ({ items: pages[number] || [] }),
    }));
    const renderer = {
      type: "pdf",
      isLoaded: () => true,
      getPdfDoc: () => ({ numPages: 3, getPage }),
      getCurrentPage: () => 2,
    };
    expect(await extractPdfPageText(renderer)).toBe("Página dos.");
    expect(getPage).toHaveBeenCalledWith(2);
    expect(await extractPdfPageText(renderer, 99)).toBe("Página tres.");
    expect(await extractPdfPageText(renderer, -3)).toBe("Página uno.");
    expect(await extractPdfPageText({ getPdfDoc: () => null })).toBe("");
    expect(await extractPdfPageText({ getPdfDoc: () => ({ numPages: 1 }) })).toBe("");
  });

  it("extrae el texto de las secciones visibles de EPUB sin duplicar documentos", async () => {
    const doc = new DOMParser().parseFromString(
      "<html><body><p>Primer párrafo.</p><p>Segundo párrafo.</p></body></html>",
      "text/html",
    );
    const renderer = {
      type: "epub",
      getView: () => ({
        renderer: {
          getContents: () => [{ doc }, { doc }],
        },
      }),
      getBook: () => ({ sections: [] }),
      getCurrentPage: () => 1,
    };
    expect(await extractEpubSectionText(renderer)).toBe("Primer párrafo.\n\nSegundo párrafo.");

    const existingDoc = document.createElement("div");
    existingDoc.innerHTML = "<p>Sección existente.</p>";
    const fallbackRenderer = {
      type: "epub",
      getView: () => ({ renderer: { getContents: () => [] } }),
      getBook: () => ({
        sections: [
          {
            createDocument: async () =>
              "<html xmlns='http://www.w3.org/1999/xhtml'><body><h2>Capítulo</h2><p>Contenido.</p></body></html>",
          },
        ],
      }),
      getCurrentPage: () => 1,
    };
    const fallbackText = await extractEpubSectionText(fallbackRenderer);
    expect(fallbackText).toContain("Capítulo");
    expect(fallbackText).toContain("Contenido.");

    const objectDocRenderer = {
      type: "epub",
      getView: () => ({ renderer: { getContents: () => [] } }),
      getBook: () => ({
        sections: [{ createDocument: async () => existingDoc }],
      }),
      getCurrentPage: () => 1,
    };
    expect(await extractEpubSectionText(objectDocRenderer)).toBe("Sección existente.");
    expect(await extractEpubSectionText({ type: "epub", getView: () => null })).toBe("");
  });

  it("obtiene la selección activa y prioriza la selección del EPUB", () => {
    const doc = {
      getSelection: () => ({ toString: () => "Selección del libro" }),
    };
    const epubRenderer = {
      getView: () => ({ renderer: { getContents: () => [{ doc }] } }),
    };
    expect(getEpubSelectionText(epubRenderer)).toBe("Selección del libro");
    expect(getEpubSelectionText({ getView: () => ({ renderer: { getContents: () => [] } }) })).toBe(
      "",
    );
    expect(getEpubSelectionText(null)).toBe("");

    const scope = { getSelection: () => ({ toString: () => "Selección global" }) };
    expect(getSelectionText(epubRenderer, scope)).toBe("Selección del libro");
    expect(getSelectionText({ getView: () => null }, scope)).toBe("Selección global");
    expect(
      getSelectionText(null, {
        getSelection: () => {
          throw new Error("no disponible");
        },
      }),
    ).toBe("");
  });

  it("captura la selección o el contenido del documento con una etiqueta", async () => {
    expect(await captureTtsSource(null)).toEqual({ text: "", label: "", kind: "none" });
    expect(await captureTtsSource({ type: "pdf", isLoaded: () => false })).toEqual({
      text: "",
      label: "",
      kind: "none",
    });

    const selectionScope = {
      getSelection: () => ({ toString: () => "  Texto   seleccionado  " }),
    };
    const pdfRenderer = {
      type: "pdf",
      isLoaded: () => true,
      getPdfDoc: () => ({
        numPages: 3,
        getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "Página PDF" }] }) }),
      }),
      getCurrentPage: () => 2,
    };
    expect(await captureTtsSource(pdfRenderer, selectionScope)).toEqual({
      text: "Texto seleccionado",
      label: "Texto seleccionado",
      kind: "selection",
    });
    expect(await captureTtsSource(pdfRenderer, { getSelection: () => null })).toEqual({
      text: "Página PDF",
      label: "Página 2 de 3",
      kind: "document",
    });
    const pdfProxy = { ...pdfRenderer, getView: () => null, getBook: () => null };
    expect(await captureTtsSource(pdfProxy, { getSelection: () => null })).toEqual({
      text: "Página PDF",
      label: "Página 2 de 3",
      kind: "document",
    });
    expect(
      await captureTtsSource({ type: "pdf", isLoaded: () => true, getPdfDoc: () => null }),
    ).toEqual({ text: "", label: "", kind: "none" });

    const epubDoc = new DOMParser().parseFromString(
      "<html><body><p>Texto EPUB</p></body></html>",
      "text/html",
    );
    const epubRenderer = {
      type: "epub",
      isLoaded: () => true,
      getCurrentPage: () => 1,
      totalPages: 4,
      getView: () => ({ renderer: { getContents: () => [{ doc: epubDoc }] } }),
      getBook: () => ({ sections: [] }),
    };
    expect(await captureTtsSource(epubRenderer, { getSelection: () => null })).toEqual({
      text: "Texto EPUB",
      label: "Sección 1 de 4",
      kind: "document",
    });
    const singleSection = { ...epubRenderer, totalPages: 1 };
    expect((await captureTtsSource(singleSection, { getSelection: () => null })).label).toBe(
      "Sección actual",
    );
  });

  it("usa la sección actual y la etiqueta de narración del renderer EPUB", async () => {
    const renderer = {
      type: "epub",
      totalPages: 9,
      getCurrentPage: () => 5,
      getCurrentSection: () => 1,
      getNarrationLabel: () => "Sección 2 de 2",
      getView: () => ({ renderer: { getContents: () => [] } }),
      getBook: () => ({
        sections: [
          { createDocument: async () => "<html><body><p>Sección uno.</p></body></html>" },
          { createDocument: async () => "<html><body><p>Sección dos.</p></body></html>" },
        ],
      }),
    };
    expect(await extractEpubSectionText(renderer)).toBe("Sección dos.");
    expect(await captureTtsSource(renderer, { getSelection: () => null })).toEqual({
      text: "Sección dos.",
      label: "Sección 2 de 2",
      kind: "document",
    });
  });

  it("lee la página PDF visible en modo scroll e ignora selecciones de otra página", async () => {
    const rect = (left, top, width, height) => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON() {
        return this;
      },
    });
    document.body.innerHTML = `
      <div class="toolbar"><input class="toolbar__input--page" value="1" /></div>
      <div class="pdfviewer">
        <div id="scroll-container">
          <div id="scroll-page-1" data-page="1">
            <div class="textLayer" data-page-number="1">
              <span id="stale-selection-text">Página uno seleccionada antes.</span>
            </div>
          </div>
          <div id="scroll-page-2" data-page="2">
            <div class="textLayer" data-page-number="2">
              <span>Página dos visible ahora.</span>
            </div>
          </div>
        </div>
      </div>
    `;
    document.querySelector(".pdfviewer").getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.getElementById("scroll-page-1").getBoundingClientRect = () => rect(0, -750, 800, 600);
    document.getElementById("scroll-page-2").getBoundingClientRect = () => rect(0, 0, 800, 600);

    const getPage = vi.fn(async (pageNumber) => ({
      getTextContent: async () => ({ items: [{ str: `Contenido de página ${pageNumber}.` }] }),
    }));
    const renderer = {
      type: "pdf",
      isLoaded: () => true,
      getCurrentPage: () => 1,
      getPdfDoc: () => ({ numPages: 2, getPage }),
    };

    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(document.getElementById("stale-selection-text"));
    selection.removeAllRanges();
    selection.addRange(range);
    try {
      expect(getSelectionText(renderer)).toBe("");
      expect(await captureTtsSource(renderer)).toEqual({
        text: "Contenido de página 2.",
        label: "Página 2 de 2",
        kind: "document",
      });
      expect(getPage).toHaveBeenCalledWith(2);
    } finally {
      selection.removeAllRanges();
    }
  });

  it("limita el texto EPUB a la página visible e ignora selecciones fuera de ella", async () => {
    const doc = new DOMParser().parseFromString(
      "<html><body><p id='oculto'>Párrafo de otra página.</p><p id='visible'>Párrafo visible en pantalla.</p></body></html>",
      "text/html",
    );
    const visibleParagraph = doc.getElementById("visible");
    const visibleRange = doc.createRange();
    visibleRange.selectNodeContents(visibleParagraph);
    const staleParagraph = doc.getElementById("oculto");
    const staleRange = doc.createRange();
    staleRange.selectNodeContents(staleParagraph);
    doc.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => staleRange,
      toString: () => "Párrafo de otra página.",
    });

    const renderer = {
      type: "epub",
      isLoaded: () => true,
      totalPages: 5,
      getCurrentPage: () => 3,
      getVisibleRange: () => visibleRange,
      getNarrationLabel: () => "Sección 2 de 5",
      getView: () => ({ renderer: { getContents: () => [{ doc }] } }),
      getBook: () => ({ sections: [] }),
    };

    expect(getEpubSelectionText(renderer)).toBe("");
    expect(await extractEpubSectionText(renderer)).toBe("Párrafo visible en pantalla.");
    expect(await captureTtsSource(renderer, { getSelection: () => null })).toEqual({
      text: "Párrafo visible en pantalla.",
      label: "Sección 2 de 5",
      kind: "document",
    });
  });
});
