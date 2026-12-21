import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  clearActiveDocument,
  loadActiveReadingProgress,
  loadReadingProgress,
  makeDocumentKey,
  saveActiveReadingProgress,
  saveReadingProgress,
  setActiveDocument,
} from "../../../shared/storage/readingProgress.js";

const file = (name, size = 100, lastModified = 1000) =>
  new File(["x".repeat(size)], name, {
    type: name.endsWith(".epub") ? "application/epub+zip" : "application/pdf",
    lastModified,
  });

describe("readingProgress", () => {
  beforeEach(() => {
    localStorage.clear();
    clearActiveDocument();
  });

  afterEach(() => {
    localStorage.clear();
    clearActiveDocument();
  });

  it("guarda y recupera la página por documento", () => {
    const first = file("primero.pdf", 10, 1);
    const second = file("segundo.pdf", 20, 2);

    setActiveDocument(first, "pdf");
    saveActiveReadingProgress("pdf", { page: 4 });
    expect(loadActiveReadingProgress("pdf").page).toBe(4);

    setActiveDocument(second, "pdf");
    expect(loadActiveReadingProgress("pdf").page).toBe(1);
    saveActiveReadingProgress("pdf", { page: 2 });

    setActiveDocument(first, "pdf");
    expect(loadActiveReadingProgress("pdf").page).toBe(4);
    expect(localStorage.getItem("pdf_last_page")).toBe("2");
  });

  it("conserva el CFI de EPUB junto con la página", () => {
    const epub = file("libro.epub", 10, 1);
    setActiveDocument(epub, "epub");
    saveActiveReadingProgress("epub", {
      page: 3,
      cfi: "epubcfi(/6/4!/4/2/2:0)",
      fraction: 0.42,
    });
    saveActiveReadingProgress("epub", { page: 5 });

    const restored = loadActiveReadingProgress("epub");
    expect(restored.page).toBe(5);
    expect(restored.cfi).toBe("epubcfi(/6/4!/4/2/2:0)");
    expect(restored.fraction).toBe(0.42);
  });

  it("usa las claves antiguas como respaldo sin documento activo", () => {
    localStorage.setItem("pdf_last_page", "6");
    localStorage.setItem("epub_last_page", "3");

    expect(loadActiveReadingProgress("pdf").page).toBe(6);
    expect(loadActiveReadingProgress("epub").page).toBe(3);
  });

  it("no mezcla el progreso de un archivo nuevo con otro documento", () => {
    const first = file("primero.pdf", 10, 1);
    const second = file("segundo.pdf", 20, 2);
    saveReadingProgress(first, "pdf", { page: 7 });

    expect(loadReadingProgress(second, "pdf").page).toBe(1);
    expect(makeDocumentKey(first, "pdf")).not.toBe(makeDocumentKey(second, "pdf"));
  });
});
