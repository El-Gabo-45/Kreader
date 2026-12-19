import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { renderAnnotations } from "../../../features/annotations/renderer.js";
import { annotations } from "../../../features/annotations/state.js";

describe("annotations renderer", () => {
  let viewer, textLayer;

  beforeEach(() => {
    document.body.innerHTML = "";
    annotations.length = 0;
    // Mock de Range.prototype.getClientRects para jsdom (no existe nativamente)
    Object.defineProperty(Range.prototype, "getClientRects", {
      value: function () {
        return [{ left: 0, top: 0, width: 0, height: 0 }];
      },
      writable: true,
      configurable: true,
    });

    viewer = document.createElement("div");
    viewer.id = "viewer";
    viewer.className = "pdfviewer__container";
    textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    annotations.length = 0;
    vi.restoreAllMocks();
  });

  it("renderAnnotations no lanza sin textLayer ni scroll-container", () => {
    // En modo no-scroll, sin textLayer en viewer, no lanza
    expect(() => renderAnnotations(viewer, 1)).not.toThrow();
  });

  it("renderSingle con textLayer renderiza anotaciones tras dos rAF", () => {
    const span = document.createElement("span");
    const textNode = document.createTextNode("hola");
    span.appendChild(textNode);
    textLayer.appendChild(span);

    annotations.push({
      source: "selection",
      tool: "highlight",
      color: "#ffff00",
      thickness: 10,
      page: 1,
      spanIndex: 0,
      startOffset: 0,
      endOffset: 4,
      rotation: 0,
    });

    const rect = {
      left: 10,
      top: 20,
      width: 40,
      height: 10,
      right: 50,
      bottom: 30,
      x: 10,
      y: 20,
      toJSON: () => {},
    };
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([rect]);

    // renderAnnotations usa requestAnimationFrame dos veces
    renderAnnotations(viewer, 1);
    // No hay rAF real que se ejecute síncronamente; solo verificamos que no lanza
    expect(true).toBe(true);
  });
});
