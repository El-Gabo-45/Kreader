import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  getVisibleScrollPdfPage,
  isSelectionVisibleForRenderer,
  rangesIntersect,
  resolvePdfPage,
} from "../../../features/tts/ttsVisibility.js";

function makeRange(startNode, startOffset, endNode = startNode, endOffset = startOffset) {
  const doc = startNode.ownerDocument;
  const range = doc.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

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

describe("ttsVisibility", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("detecta solapamiento entre rangos DOM", () => {
    document.body.innerHTML = "<p id='a'>abcdef</p><p id='b'>ghijkl</p>";
    const textA = document.getElementById("a").firstChild;
    const textB = document.getElementById("b").firstChild;
    const first = makeRange(textA, 0, textA, 4);
    const inside = makeRange(textA, 1, textA, 3);
    const touching = makeRange(textA, 3, textA, 6);
    const outside = makeRange(textB, 0, textB, 3);

    expect(rangesIntersect(first, inside)).toBe(true);
    expect(rangesIntersect(first, touching)).toBe(true);
    expect(rangesIntersect(first, first)).toBe(true);
    expect(rangesIntersect(first, outside)).toBe(false);
  });

  it("acepta selecciones visibles de EPUB y descarta las de otra página", () => {
    const doc = document.implementation.createHTMLDocument("epub");
    doc.body.innerHTML = "<p id='visible'>Visible</p><p id='hidden'>Oculta</p>";
    const visible = doc.getElementById("visible").firstChild;
    const hidden = doc.getElementById("hidden").firstChild;
    const renderer = {
      type: "epub",
      getVisibleRange: () => makeRange(visible, 0, visible, 7),
    };

    expect(isSelectionVisibleForRenderer(renderer, makeRange(visible, 1, visible, 5))).toBe(true);
    expect(isSelectionVisibleForRenderer(renderer, makeRange(hidden, 0, hidden, 6))).toBe(false);
  });

  it("prioriza la página visible del PDF en modo scroll y descarta selecciones ocultas", () => {
    document.body.innerHTML = `
      <div class="toolbar"><input class="toolbar__input--page" value="1" /></div>
      <div class="pdfviewer">
        <div id="scroll-container">
          <div id="scroll-page-1" data-page="1">
            <div class="textLayer"><span id="old-page">Anterior</span></div>
          </div>
          <div id="scroll-page-2" data-page="2">
            <div class="textLayer"><span id="current-page">Visible</span></div>
          </div>
        </div>
      </div>
    `;
    mockRect(document.querySelector(".pdfviewer"), 0, 0, 800, 600);
    mockRect(document.getElementById("scroll-page-1"), 0, -700, 800, 600);
    mockRect(document.getElementById("scroll-page-2"), 0, 0, 800, 600);

    const oldText = document.getElementById("old-page").firstChild;
    const currentText = document.getElementById("current-page").firstChild;
    const renderer = {
      type: "pdf",
      getCurrentPage: () => 1,
      getPdfDoc: () => ({ numPages: 2 }),
    };

    expect(getVisibleScrollPdfPage()).toBe(2);
    expect(resolvePdfPage(renderer)).toBe(2);
    expect(isSelectionVisibleForRenderer(renderer, makeRange(currentText, 0, currentText, 7))).toBe(
      true,
    );
    expect(isSelectionVisibleForRenderer(renderer, makeRange(oldText, 0, oldText, 8))).toBe(false);
  });
});
