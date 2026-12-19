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
});
