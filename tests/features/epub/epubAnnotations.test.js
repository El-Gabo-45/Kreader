import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  drawHighlight,
  drawUnderline,
  setupEpubAnnotations,
} from "../../../features/epub/epubAnnotations.js";
import { viewerState } from "../../../shared/state/viewerState.js";

function makeRange() {
  return {
    collapsed: false,
    toString: () => "texto seleccionado",
    getClientRects: () => [
      { left: 10, top: 20, width: 80, height: 12 },
      { left: 100, top: 20, width: 40, height: 12 },
    ],
  };
}

function createFixture({ fixed = false } = {}) {
  const view = document.createElement("div");
  const renderer = document.createElement("div");
  const doc = document.implementation.createHTMLDocument("book");
  const range = makeRange();
  let currentSelection = null;

  const fakeSelection = {
    get isCollapsed() {
      return !currentSelection;
    },
    get rangeCount() {
      return currentSelection ? 1 : 0;
    },
    getRangeAt: () => currentSelection,
    removeAllRanges: vi.fn(),
  };

  Object.defineProperty(doc, "getSelection", {
    configurable: true,
    value: () => fakeSelection,
  });
  view.isFixedLayout = fixed;
  view.renderer = renderer;
  view.getCFI = vi.fn(() => "epubcfi(/6/2!/4/2,/1:0,/1:4)");
  view.addAnnotation = vi.fn(() => Promise.resolve());
  view.resolveNavigation = vi.fn(() => ({
    index: 0,
    anchor: () => range,
  }));
  view.getContents = () => [{ index: 0, doc }];
  renderer.getContents = () => [{ index: 0, doc }];

  const manager = setupEpubAnnotations({ view });
  renderer.dispatchEvent(new CustomEvent("load", { detail: { doc, index: 0 } }));

  return {
    view,
    renderer,
    doc,
    range,
    manager,
    select() {
      currentSelection = range;
    },
    selection: fakeSelection,
  };
}

describe("epubAnnotations", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    viewerState.tool = null;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    viewerState.tool = null;
  });

  it("dibuja resaltado y subrayado como SVG", () => {
    const highlight = drawHighlight([{ left: 5, top: 10, width: 50, height: 20 }], {
      color: "#ffff00",
      thickness: 10,
    });
    expect(highlight.tagName.toLowerCase()).toBe("g");
    expect(highlight.querySelectorAll("rect")).toHaveLength(1);
    expect(highlight.querySelector("rect").getAttribute("fill")).toBe("#ffff00");

    const underline = drawUnderline([{ left: 5, top: 10, width: 50, height: 20 }], {
      color: "#ff0000",
      thickness: 3,
    });
    const rect = underline.querySelector("rect");
    expect(rect.getAttribute("fill")).toBe("#ff0000");
    expect(rect.getAttribute("height")).toBe("3");
  });

  it("crea una anotación al seleccionar texto con la herramienta activa", () => {
    const fixture = createFixture();
    viewerState.tool = "highlight";

    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    expect(fixture.view.getCFI).toHaveBeenCalledWith(0, fixture.range);
    expect(fixture.view.addAnnotation).toHaveBeenCalledWith({
      value: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
    });
    expect(fixture.selection.removeAllRanges).toHaveBeenCalled();
    expect(fixture.manager.annotations.size).toBe(1);
  });

  it("no crea anotaciones sin herramienta activa", () => {
    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));
    expect(fixture.view.addAnnotation).not.toHaveBeenCalled();
  });

  it("pinta la anotación cuando foliate emite draw-annotation", () => {
    const fixture = createFixture();
    viewerState.tool = "underline";
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const draw = vi.fn();
    fixture.view.dispatchEvent(
      new CustomEvent("draw-annotation", {
        detail: {
          annotation: { value: "epubcfi(/6/2!/4/2,/1:0,/1:4)" },
          draw,
        },
      }),
    );

    expect(draw).toHaveBeenCalledTimes(1);
    const [drawFn] = draw.mock.calls[0];
    const element = drawFn([{ left: 1, top: 2, width: 3, height: 4 }]);
    expect(element.querySelector("rect")).not.toBeNull();
  });

  it("en maquetación fija dibuja una capa dentro del documento", () => {
    const fixture = createFixture({ fixed: true });
    viewerState.tool = "highlight";

    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const overlay = fixture.doc.getElementById("kreader-epub-annotations");
    expect(overlay).not.toBeNull();
    expect(overlay.children.length).toBe(2);
  });
});
