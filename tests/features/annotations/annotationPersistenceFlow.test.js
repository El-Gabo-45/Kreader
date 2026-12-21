import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { initSelection } from "../../../features/annotations/selectionController.js";
import { annotations } from "../../../features/annotations/state.js";
import { viewerState } from "../../../shared/state/viewerState.js";
import { loadAnnotations } from "../../../shared/storage/annotationStore.js";
import { clearActiveDocument, setActiveDocument } from "../../../shared/storage/readingProgress.js";

describe("selectionController persistence", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearActiveDocument();
    annotations.length = 0;
    viewerState.tool = null;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearActiveDocument();
    annotations.length = 0;
    viewerState.tool = null;
  });

  it("guarda una selección PDF con id, selectionId y extracto en el documento activo", () => {
    const viewer = document.createElement("div");
    viewer.id = "viewer";
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const span = document.createElement("span");
    const textNode = document.createTextNode("hola mundo");
    span.appendChild(textNode);
    textLayer.appendChild(span);
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    const file = new File(["x"], "seleccion.pdf", {
      type: "application/pdf",
      lastModified: 10,
    });
    setActiveDocument(file, "pdf");
    viewerState.tool = "highlight";

    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 4);
    window.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
      removeAllRanges: () => {},
    });

    initSelection({ viewer, getCurrentPage: () => 3, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      source: "selection",
      tool: "highlight",
      page: 3,
      spanIndex: 0,
      startOffset: 0,
      endOffset: 4,
      excerpt: "hola",
    });
    expect(typeof annotations[0].id).toBe("string");
    expect(typeof annotations[0].selectionId).toBe("string");

    const stored = loadAnnotations(file, "pdf");
    expect(stored).toHaveLength(1);
    expect(stored[0].selectionId).toBe(annotations[0].selectionId);
    expect(stored[0].excerpt).toBe("hola");
  });
});
