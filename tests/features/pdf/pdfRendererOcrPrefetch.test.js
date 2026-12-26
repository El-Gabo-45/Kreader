import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const pageRendererMock = vi.hoisted(() => ({
  renderPage: vi.fn(async () => true),
  runOCRForPage: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  rotateLeft: vi.fn(),
  rotateRight: vi.fn(),
  flip: vi.fn(),
  getScale: vi.fn(() => 1.5),
  setScale: vi.fn(),
  getRotation: vi.fn(() => 0),
  setRotation: vi.fn(),
  cancelRender: vi.fn(),
  setActivePageQualityCanvas: vi.fn(),
  transferPageQuality: vi.fn(),
}));

vi.mock("../../../features/pdf/pageRenderer.js", () => pageRendererMock);

describe("pdfRenderer OCR anticipado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    pageRendererMock.renderPage.mockResolvedValue(true);
    pageRendererMock.runOCRForPage.mockImplementation(
      async ({ pageNumber, background = false }) => ({
        repaired: true,
        lineCount: 2,
        wordCount: 2,
        pageNumber,
        background,
      }),
    );
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 6 },
      })),
    };
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete window.pdfjsLib;
  });

  it("no anticipa OCR hasta activarlo y luego prepara la página siguiente al avanzar", async () => {
    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const canvas = document.createElement("canvas");
    const textLayer = document.createElement("div");
    const viewer = document.createElement("div");
    viewer.append(canvas, textLayer);
    document.body.appendChild(viewer);

    const pdf = await createPdfRenderer({ canvas, textLayer, viewer, url: "./x.pdf" });
    await pdf.renderPage(2);
    expect(pageRendererMock.runOCRForPage).not.toHaveBeenCalled();

    const result = await pdf.runOCR(2);
    expect(result).toMatchObject({ repaired: true, pageNumber: 2 });

    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 3, background: true }),
      ),
    );

    await pdf.renderPage(3);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 4, background: true }),
      ),
    );

    pdf.setCurrentPage(4);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 5, background: true }),
      ),
    );
  });

  it("prepara la página siguiente aunque el render de la página actual se cancele", async () => {
    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const canvas = document.createElement("canvas");
    const textLayer = document.createElement("div");
    const viewer = document.createElement("div");
    viewer.append(canvas, textLayer);
    document.body.appendChild(viewer);

    const pdf = await createPdfRenderer({ canvas, textLayer, viewer, url: "./x.pdf" });
    await pdf.runOCR(1);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 2, background: true }),
      ),
    );
    pageRendererMock.runOCRForPage.mockClear();

    let resolvePage2;
    pageRendererMock.renderPage
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePage2 = resolve;
          }),
      )
      .mockImplementationOnce(async () => true);

    const pendingPage2 = pdf.renderPage(2);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 3, background: true }),
      ),
    );

    await pdf.renderPage(3);
    resolvePage2(false);
    await expect(pendingPage2).resolves.toBe(false);
  });

  it("al saltar a otra página prepara la visible y la siguiente si el OCR ya está activo", async () => {
    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const canvas = document.createElement("canvas");
    const textLayer = document.createElement("div");
    const viewer = document.createElement("div");
    viewer.append(canvas, textLayer);
    document.body.appendChild(viewer);

    const pdf = await createPdfRenderer({ canvas, textLayer, viewer, url: "./x.pdf" });
    await pdf.runOCR(1);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 2, background: true }),
      ),
    );
    pageRendererMock.runOCRForPage.mockClear();

    await pdf.renderPage(4);
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 4, background: true }),
      ),
    );
    await vi.waitFor(() =>
      expect(pageRendererMock.runOCRForPage).toHaveBeenCalledWith(
        expect.objectContaining({ pageNumber: 5, background: true }),
      ),
    );
  });
});
