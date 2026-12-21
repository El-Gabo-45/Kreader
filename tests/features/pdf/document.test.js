import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { loadPDF } from "../../../features/pdf/document.js";

describe("document.js", () => {
  afterEach(() => {
    delete window.pdfjsLib;
    document.querySelector("base")?.remove();
  });

  it("usa rutas que funcionan bajo una subruta de GitHub Pages", async () => {
    document.head.insertAdjacentHTML(
      "afterbegin",
      '<base href="https://example.github.io/Kreader/"/>',
    );
    const pdfDocument = { numPages: 2, getPage: vi.fn() };
    const getDocument = vi.fn(() => ({ promise: Promise.resolve(pdfDocument) }));
    window.pdfjsLib = { GlobalWorkerOptions: { workerSrc: "" }, getDocument };

    await expect(loadPDF("./sample.pdf")).resolves.toBe(pdfDocument);
    expect(window.pdfjsLib.GlobalWorkerOptions.workerSrc).toBe(
      "https://example.github.io/Kreader/pdfjs/pdf.worker.mjs",
    );
    expect(getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "./sample.pdf",
        cMapUrl: "https://example.github.io/Kreader/pdfjs/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "https://example.github.io/Kreader/pdfjs/standard_fonts/",
        useSystemFonts: true,
      }),
    );
  });
});
