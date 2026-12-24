import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { createNarrationChunk, getNarrationPage } from "../../../features/tts/ttsNarration.js";

function mockRect(element, left, top, width, height) {
  element.getBoundingClientRect = () => ({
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
}

describe("ttsNarration (contenido visible)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("recorta la narración EPUB a la página visible en lugar de toda la sección", async () => {
    const doc = new DOMParser().parseFromString(
      "<html><body><p id='visible'>Página visible del EPUB.</p><p id='oculta'>Página oculta del EPUB.</p></body></html>",
      "text/html",
    );
    const visible = doc.getElementById("visible");
    const visibleRange = doc.createRange();
    visibleRange.selectNodeContents(visible);
    const renderer = {
      type: "epub",
      totalPages: 4,
      getCurrentPage: () => 2,
      getNarrationLabel: () => "Sección 1 de 2",
      getVisibleRange: () => visibleRange,
      getView: () => ({ renderer: { getContents: () => [{ doc }] } }),
      getBook: () => ({ sections: [{}, {}] }),
    };

    const chunk = await createNarrationChunk(renderer);

    expect(chunk.text).toBe("Página visible del EPUB.");
    expect(chunk.text).not.toContain("Página oculta");
    expect(chunk.page).toBe(2);
    expect(chunk.total).toBe(4);
    expect(chunk.label).toBe("Sección 1 de 2");
    expect(chunk.textMap.positions).toHaveLength(chunk.text.length);
    expect(chunk.textMap.positions.every((pos) => visible.contains(pos.node))).toBe(true);
  });

  it("usa la página PDF visible en modo scroll aunque el renderer tenga otra página actual", async () => {
    document.body.innerHTML = `
      <div class="toolbar"><input class="toolbar__input--page" value="1" /></div>
      <div class="pdfviewer">
        <div id="scroll-container">
          <div id="scroll-page-1" data-page="1">
            <div class="textLayer" data-page-number="1"><span>Página uno.</span></div>
          </div>
          <div id="scroll-page-2" data-page="2">
            <div class="textLayer" data-page-number="2"><span>Página dos visible.</span></div>
          </div>
        </div>
      </div>
    `;
    mockRect(document.querySelector(".pdfviewer"), 0, 0, 800, 600);
    mockRect(document.getElementById("scroll-page-1"), 0, -750, 800, 600);
    mockRect(document.getElementById("scroll-page-2"), 0, 0, 800, 600);

    const renderer = {
      type: "pdf",
      totalPages: 2,
      getCurrentPage: () => 1,
      getPdfDoc: () => ({
        numPages: 2,
        getPage: async () => ({
          getTextContent: async () => ({ items: [{ str: "Texto alternativo del PDF." }] }),
        }),
      }),
    };

    expect(getNarrationPage(renderer)).toBe(2);
    const chunk = await createNarrationChunk(renderer);
    expect(chunk.page).toBe(2);
    expect(chunk.label).toBe("Página 2 de 2");
    expect(chunk.text).toBe("Página dos visible.");
    expect(chunk.text).not.toContain("Página uno");
  });
});
