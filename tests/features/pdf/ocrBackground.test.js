import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  pdfDoc: { numPages: 5 },
  runOCR: vi.fn(),
  applyCachedOCR: vi.fn(() => true),
}));

vi.mock("../../../features/pdf/document.js", () => ({
  getPdfDoc: () => mocks.pdfDoc,
}));

vi.mock("../../../features/pdf/ocr.js", () => ({
  runOCR: mocks.runOCR,
  applyCachedOCR: mocks.applyCachedOCR,
}));

import { runOCRForPage } from "../../../features/pdf/pageRenderer.js";

describe("runOCRForPage en segundo plano", () => {
  afterEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    mocks.applyCachedOCR.mockImplementation(() => true);
  });

  it("reconoce una página no renderizada y la proyecta cuando pasa a ser la visible", async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const page = {
      rotate: 0,
      getViewport: vi.fn(({ scale }) => ({ width: 80 * scale, height: 100 * scale })),
    };
    const pdfDoc = mocks.pdfDoc;
    pdfDoc.getPage = vi.fn(async () => page);
    const canvas = document.createElement("canvas");
    const mainLayer = document.createElement("div");
    mainLayer.className = "textLayer";
    mainLayer.dataset.pageNumber = "2";
    document.body.append(canvas, mainLayer);

    mocks.runOCR.mockImplementation(async ({ isCurrent, textLayer }) => {
      expect(textLayer.isConnected).toBe(false);
      expect(isCurrent()).toBe(true);
      await gate;
      return { repaired: true, lineCount: 2, wordCount: 2 };
    });

    const task = runOCRForPage({
      pageNumber: 3,
      pdfDoc,
      canvas,
      textLayer: mainLayer,
      background: true,
    });

    await vi.waitFor(() => expect(mocks.runOCR).toHaveBeenCalledTimes(1));
    mainLayer.dataset.pageNumber = "3";
    canvas.width = 120;
    release();

    await expect(task).resolves.toMatchObject({ repaired: true, lineCount: 2 });
    expect(mocks.applyCachedOCR).toHaveBeenCalledWith(
      expect.objectContaining({
        page,
        pageNumber: 3,
        textLayer: mainLayer,
      }),
    );
  });
});
