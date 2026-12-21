import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  getPdfAnnotations,
  removePdfAnnotations,
  replacePdfAnnotations,
} from "../../../features/annotations/pdfAnnotationActions.js";
import { annotations } from "../../../features/annotations/state.js";
import { loadAnnotations } from "../../../shared/storage/annotationStore.js";
import { clearActiveDocument, setActiveDocument } from "../../../shared/storage/readingProgress.js";

describe("pdfAnnotationActions", () => {
  beforeEach(() => {
    localStorage.clear();
    clearActiveDocument();
    annotations.length = 0;
  });

  afterEach(() => {
    localStorage.clear();
    clearActiveDocument();
    annotations.length = 0;
    vi.restoreAllMocks();
  });

  it("filtra anotaciones de búsqueda al listar y elimina piezas por selectionId", () => {
    const file = new File(["x"], "acciones.pdf", {
      type: "application/pdf",
      lastModified: 20,
    });
    setActiveDocument(file, "pdf");

    replacePdfAnnotations([
      {
        id: "s1",
        selectionId: "sel-1",
        source: "selection",
        tool: "highlight",
        page: 1,
        spanIndex: 0,
        startOffset: 0,
        endOffset: 2,
      },
      {
        id: "s2",
        selectionId: "sel-1",
        source: "selection",
        tool: "highlight",
        page: 1,
        spanIndex: 1,
        startOffset: 0,
        endOffset: 3,
      },
      {
        id: "other",
        selectionId: "sel-2",
        source: "selection",
        tool: "underline",
        page: 2,
        spanIndex: 0,
        startOffset: 0,
        endOffset: 2,
      },
    ]);
    annotations.push({ source: "search", tool: "highlight", word: "x", page: 1 });

    expect(getPdfAnnotations()).toHaveLength(3);
    expect(getPdfAnnotations().filter((a) => a.source === "search")).toHaveLength(0);

    const removed = removePdfAnnotations({ id: "s1" });
    expect(removed).toBe(2);
    expect(getPdfAnnotations()).toHaveLength(1);
    expect(getPdfAnnotations()[0].selectionId).toBe("sel-2");

    const stored = loadAnnotations(file, "pdf");
    expect(stored).toHaveLength(1);
    expect(stored[0].selectionId).toBe("sel-2");
  });

  it("no elimina anotaciones de búsqueda ni hace nada si no coincide", () => {
    annotations.push({ source: "search", tool: "highlight", word: "x", page: 1 });
    expect(removePdfAnnotations({ id: "nope" })).toBe(0);
    expect(removePdfAnnotations({ selectionId: "nope" })).toBe(0);
    expect(annotations).toHaveLength(1);
  });
});
