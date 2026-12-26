import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { destroyPDF, getPdfDoc, loadPDF } from "../../../features/pdf/document.js";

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

  it("prepara un PDF sin sustituir el documento activo hasta confirmarlo", async () => {
    const activeDocument = { numPages: 2, destroy: vi.fn() };
    const stagedDocument = { numPages: 4, destroy: vi.fn() };
    const getDocument = vi
      .fn()
      .mockReturnValueOnce({ promise: Promise.resolve(activeDocument) })
      .mockReturnValueOnce({ promise: Promise.resolve(stagedDocument) });
    window.pdfjsLib = { GlobalWorkerOptions: { workerSrc: "" }, getDocument };

    await loadPDF("./active.pdf");
    await loadPDF("./staged.pdf", { activate: false });

    expect(getPdfDoc()).toBe(activeDocument);
    await destroyPDF(stagedDocument);
    expect(getPdfDoc()).toBe(activeDocument);

    await destroyPDF(activeDocument);
  });

  it("cancela la tarea PDF cuando la solicitud deja de ser vigente", async () => {
    let rejectLoading;
    const loadingTask = {
      promise: new Promise((_resolve, reject) => {
        rejectLoading = reject;
      }),
      destroy: vi.fn(() => {
        rejectLoading(new Error("PDF loading cancelled"));
        return Promise.resolve();
      }),
    };
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(() => loadingTask),
    };
    const controller = new AbortController();
    const loading = loadPDF("./slow.pdf", { signal: controller.signal });

    await Promise.resolve();
    controller.abort();

    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
    expect(loadingTask.destroy).toHaveBeenCalledTimes(1);
  });
});
