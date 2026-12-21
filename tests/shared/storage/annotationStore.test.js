import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  clearAnnotationsFor,
  loadActiveAnnotations,
  loadAnnotations,
  saveActiveAnnotations,
  saveAnnotations,
} from "../../../shared/storage/annotationStore.js";
import { clearActiveDocument, setActiveDocument } from "../../../shared/storage/readingProgress.js";

const makeFile = (name) =>
  new File(["x"], name, {
    type: name.endsWith(".epub") ? "application/epub+zip" : "application/pdf",
    lastModified: 1234,
  });

const pdfAnnotation = {
  id: "pdf-1",
  selectionId: "sel-1",
  source: "selection",
  tool: "highlight",
  color: "#ff0000",
  thickness: 6,
  page: 2,
  rotation: 90,
  spanIndex: 1,
  startOffset: 0,
  endOffset: 4,
  excerpt: "hola",
  createdAt: 1000,
};

const epubAnnotation = {
  id: "epub-1",
  source: "book",
  tool: "underline",
  color: "#0000ff",
  thickness: 3,
  cfi: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
  index: 2,
  excerpt: "texto",
  chapter: "Capítulo 2",
  createdAt: 2000,
};

describe("annotationStore", () => {
  beforeEach(() => {
    localStorage.clear();
    clearActiveDocument();
  });

  afterEach(() => {
    localStorage.clear();
    clearActiveDocument();
  });

  it("guarda y recupera anotaciones PDF por documento", () => {
    const first = makeFile("primero.pdf");
    const second = makeFile("segundo.pdf");

    saveAnnotations(first, "pdf", [
      pdfAnnotation,
      { source: "search", tool: "highlight", word: "x", page: 1 },
      { tool: "highlight", page: 1 },
    ]);

    const restored = loadAnnotations(first, "pdf");
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      id: "pdf-1",
      selectionId: "sel-1",
      page: 2,
      rotation: 90,
      spanIndex: 1,
      startOffset: 0,
      endOffset: 4,
      excerpt: "hola",
    });
    expect(loadAnnotations(second, "pdf")).toEqual([]);
  });

  it("guarda anotaciones de libros con CFI, índice y capítulo", () => {
    const book = makeFile("libro.epub");
    saveAnnotations(book, "epub", [epubAnnotation]);

    expect(loadAnnotations(book, "epub")).toEqual([
      expect.objectContaining({
        id: "epub-1",
        tool: "underline",
        cfi: epubAnnotation.cfi,
        index: 2,
        chapter: "Capítulo 2",
      }),
    ]);
  });

  it("elimina búsquedas efímeras y genera id si falta", () => {
    const file = makeFile("doc.pdf");
    const saved = saveAnnotations(file, "pdf", [
      { source: "search", tool: "highlight", page: 1 },
      {
        source: "selection",
        tool: "underline",
        page: 1,
        spanIndex: 0,
        startOffset: 0,
        endOffset: 2,
      },
    ]);

    expect(saved).toHaveLength(1);
    expect(typeof saved[0].id).toBe("string");
    expect(saved[0].id.length).toBeGreaterThan(0);
    expect(loadAnnotations(file, "pdf")[0].id).toBe(saved[0].id);
  });

  it("usa el documento activo para las variantes activas y limpia al quedar vacío", () => {
    const file = makeFile("activo.pdf");
    setActiveDocument(file, "pdf");
    saveActiveAnnotations([pdfAnnotation]);
    expect(loadActiveAnnotations()).toHaveLength(1);

    saveActiveAnnotations([]);
    expect(loadActiveAnnotations()).toEqual([]);

    saveActiveAnnotations([pdfAnnotation]);
    expect(clearAnnotationsFor(file, "pdf")).toBe(true);
    expect(loadAnnotations(file, "pdf")).toEqual([]);
  });
});
