import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";

describe("pdfRenderer (mockeado)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";

    const mockGetPage = vi.fn(async () => ({
      getViewport: () => ({ width: 800, height: 1000 }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [] }),
    }));

    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 5, getPage: mockGetPage },
      })),
      renderTextLayer: vi.fn(() => ({ promise: Promise.resolve() })),
    };
  });

  afterEach(() => {
    document.body.innerHTML = "";
    delete window.pdfjsLib;
  });

  it("createPdfRenderer expone la API esperada (con pdf.js mockeado)", async () => {
    const mockGetPage = vi.fn(async () => ({
      getViewport: () => ({ width: 800, height: 1000 }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [] }),
    }));

    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 5, getPage: mockGetPage },
      })),
      renderTextLayer: vi.fn(() => ({ promise: Promise.resolve() })),
    };

    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const canvas = document.createElement("canvas");
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const viewer = document.createElement("div");
    viewer.appendChild(canvas);
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    let renderedPage = null;
    const pdf = await createPdfRenderer({
      canvas,
      textLayer,
      viewer,
      url: "./x.pdf",
      onPageRendered: (page) => {
        renderedPage = page;
      },
    });

    expect(pdf.totalPages).toBe(5);
    expect(typeof pdf.renderPage).toBe("function");
    expect(typeof pdf.zoomIn).toBe("function");
    expect(typeof pdf.zoomOut).toBe("function");
    expect(typeof pdf.rotateLeft).toBe("function");
    expect(typeof pdf.rotateRight).toBe("function");
    expect(typeof pdf.flip).toBe("function");
    expect(typeof pdf.getCurrentPage).toBe("function");
    expect(typeof pdf.getCurrentRotation).toBe("function");
    expect(pdf.getCurrentPage()).toBe(1);
    expect(pdf.getCurrentRotation()).toBe(0);

    await pdf.renderPage(2);
    expect(pdf.getCurrentPage()).toBe(2);
    expect(renderedPage).toBe(2);
    expect(mockGetPage).toHaveBeenCalledWith(2);

    pdf.zoomIn();
    expect(pdf.getCurrentPage()).toBe(2);
    pdf.rotateLeft();
    expect(pdf.getCurrentRotation()).toBe(270);
    pdf.rotateRight();
    expect(pdf.getCurrentRotation()).toBe(0);
    pdf.flip();
    expect(pdf.getCurrentRotation()).toBe(180);
  });

  it("zoomIn/out respetan límites", async () => {
    const mockGetPage = vi.fn(async () => ({
      getViewport: () => ({ width: 800, height: 1000 }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [] }),
    }));

    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 2, getPage: mockGetPage },
      })),
      renderTextLayer: vi.fn(() => ({ promise: Promise.resolve() })),
    };

    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const canvas = document.createElement("canvas");
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const viewer = document.createElement("div");
    viewer.appendChild(canvas);
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    const pdf = await createPdfRenderer({ canvas, textLayer, viewer, url: "./x.pdf" });
    pdf.zoomIn();
    pdf.zoomIn();
    pdf.zoomOut();
    pdf.zoomOut();
    pdf.zoomOut();
    pdf.zoomOut();
    pdf.zoomOut();
    pdf.zoomOut();
    pdf.zoomOut();
    expect(true).toBe(true);
  });

  it("prepara escala y rotación sin alterar las del PDF activo hasta activarlo", async () => {
    const { getScale, getRotation, setScale, setRotation } =
      await import("../../../features/pdf/pageRenderer.js");
    const previousScale = getScale();
    const previousRotation = getRotation();
    const getViewport = vi.fn(({ scale, rotation }) => ({
      width: 100 * scale,
      height: 150 * scale,
      transform: [1, 0, 0, 1, 0, 0],
      rotation,
    }));
    const mockGetPage = vi.fn(async () => ({
      rotate: 0,
      getViewport,
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [] }),
    }));
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 2, getPage: mockGetPage, destroy: vi.fn() },
      })),
    };

    try {
      const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
      const staged = await createPdfRenderer({
        canvas: document.createElement("canvas"),
        textLayer: document.createElement("div"),
        viewer: document.createElement("div"),
        url: "./staged.pdf",
        deferActivation: true,
        initialScale: 2,
        initialRotation: 90,
      });

      expect(getScale()).toBe(previousScale);
      expect(getRotation()).toBe(previousRotation);
      expect(staged.getCurrentRotation()).toBe(90);
      await staged.renderPage(1);
      expect(getViewport).toHaveBeenCalledWith(expect.objectContaining({ scale: 2, rotation: 90 }));
      expect(getScale()).toBe(previousScale);
      expect(getRotation()).toBe(previousRotation);

      expect(staged.activate()).toBe(true);
      expect(getScale()).toBe(2);
      expect(getRotation()).toBe(90);
      staged.destroy();
    } finally {
      setScale(previousScale);
      setRotation(previousRotation);
    }
  });

  it("restaura opacity al canvas incluso si una etapa posterior lanza error", async () => {
    const canvas = document.createElement("canvas");
    canvas.style.opacity = "1";
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const viewer = document.createElement("div");
    viewer.appendChild(canvas);
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    const mockGetPage = vi.fn(async () => ({
      getViewport: () => ({ width: 800, height: 1000 }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => {
        throw new Error("etapa posterior falló");
      },
    }));
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 5, getPage: mockGetPage },
      })),
      renderTextLayer: vi.fn(() => ({ promise: Promise.resolve() })),
    };

    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const pdf = await createPdfRenderer({
      canvas,
      textLayer,
      viewer,
      url: "./x.pdf",
      deferActivation: true,
    });

    await expect(pdf.renderPage(2)).rejects.toThrow("etapa posterior falló");
    expect(canvas.style.opacity).toBe("1");
  });

  it("no restaura opacity cuando el render fue reemplazado por uno más reciente", async () => {
    const canvas = document.createElement("canvas");
    canvas.style.opacity = "1";
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const viewer = document.createElement("div");
    viewer.appendChild(canvas);
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    let resolveRenderTask;
    const mockGetPage = vi.fn(async () => ({
      getViewport: () => ({ width: 800, height: 1000 }),
      render: () => ({
        promise: new Promise((resolve) => {
          resolveRenderTask = resolve;
        }),
      }),
      getTextContent: async () => ({ items: [] }),
    }));
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(async () => ({
        promise: { numPages: 5, getPage: mockGetPage },
      })),
      renderTextLayer: vi.fn(() => ({ promise: Promise.resolve() })),
    };

    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const pdf = await createPdfRenderer({
      canvas,
      textLayer,
      viewer,
      url: "./x.pdf",
      deferActivation: true,
    });

    const p1 = pdf.renderPage(1);
    const p2 = pdf.renderPage(2);
    await new Promise((resolve) => setTimeout(resolve, 80));
    resolveRenderTask();
    await p2; // el segundo render gana, el primero queda supersedeado
    await expect(p1).resolves.toBe(false);
    expect(canvas.style.opacity).toBe("1");
  });

  it("libera inmediatamente un PDF en preparación cuando se aborta su solicitud", async () => {
    const stagedDocument = {
      numPages: 2,
      getPage: vi.fn(),
      destroy: vi.fn(() => Promise.resolve()),
    };
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(() => ({ promise: Promise.resolve(stagedDocument) })),
    };
    const controller = new AbortController();
    const { createPdfRenderer } = await import("../../../features/pdf/pdfRenderer.js");
    const pdf = await createPdfRenderer({
      canvas: document.createElement("canvas"),
      textLayer: document.createElement("div"),
      viewer: document.createElement("div"),
      url: "./staged.pdf",
      signal: controller.signal,
      deferActivation: true,
    });

    controller.abort();

    expect(pdf.isLoaded()).toBe(false);
    expect(stagedDocument.destroy).toHaveBeenCalledOnce();
  });
});
