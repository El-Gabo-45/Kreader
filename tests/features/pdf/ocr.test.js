import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const paddleMock = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("@paddleocr/paddleocr-js", () => ({
  PaddleOCR: {
    create: paddleMock.create,
  },
}));

function createPage() {
  return {
    pageNumber: 1,
    rotate: 0,
    getViewport: vi.fn(({ scale, rotation = 0 }) => ({
      scale,
      rotation,
      width: 80 * scale,
      height: 100 * scale,
      convertToPdfPoint: (x, y) => [x / scale, y / scale],
      convertToViewportPoint: (x, y) => [x * scale, y * scale],
    })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
  };
}

function mockCanvasContext() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({}));
}

describe("OCR local PP-OCRv5", () => {
  afterEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("reconstruye la capa y vuelve a proyectarla al cambiar zoom", async () => {
    const predict = vi.fn(async () => [
      {
        items: [
          {
            text: "Hola",
            score: 0.98,
            poly: [
              [44, 88],
              [88, 88],
              [88, 110],
              [44, 110],
            ],
          },
        ],
        metrics: { recognizedCount: 1, detectedBoxes: 1 },
      },
    ]);
    paddleMock.create.mockResolvedValue({ predict, dispose: vi.fn() });
    mockCanvasContext();

    const { applyCachedOCR, repairTextLayerIfCorrupt } =
      await import("../../../features/pdf/ocr.js");
    const page = createPage();
    const layer = document.createElement("div");
    layer.innerHTML = "<span>texto de fuente rota</span>";
    document.body.appendChild(layer);

    const result = await repairTextLayerIfCorrupt({
      textLayer: layer,
      page,
      pageNumber: 1,
      viewport: page.getViewport({ scale: 1.5 }),
      force: true,
    });

    expect(result.repaired).toBe(true);
    expect(result.lineCount).toBe(1);
    expect(result.wordCount).toBe(1);
    expect(layer.textContent).toBe("Hola ");
    expect(layer.querySelector(".ocr-text-span").style.left).toBe("30px");
    expect(layer.querySelector(".ocr-text-span").style.color).toBe("transparent");
    expect(layer.querySelector(".ocr-text-span").style.background).toBe("transparent");

    expect(paddleMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        textDetectionModelName: "PP-OCRv5_mobile_det",
        textDetectionModelAsset: {
          url: expect.stringContaining("ocr-models/detection-PP-OCRv5_mobile_det.tar"),
        },
        textRecognitionModelName: "latin_PP-OCRv5_mobile_rec",
        textRecognitionModelAsset: {
          url: expect.stringContaining("ocr-models/recognition-latin_PP-OCRv5_mobile_rec.tar"),
        },
        worker: expect.any(Boolean),
        ortOptions: expect.objectContaining({
          backend: "wasm",
          wasmPaths: expect.stringContaining("ocr-runtime/"),
        }),
      }),
    );

    layer.replaceChildren();
    const zoomed = page.getViewport({ scale: 2 });
    expect(applyCachedOCR({ page, pageNumber: 1, textLayer: layer, viewport: zoomed })).toBe(true);
    expect(layer.textContent).toBe("Hola ");
    expect(layer.querySelector(".ocr-text-span").style.left).toBe("40px");
    expect(predict).toHaveBeenCalledTimes(1);
  });

  it("no comparte el OCR cacheado entre documentos diferentes", async () => {
    const predict = vi.fn(async () => [
      {
        items: [
          {
            text: "Documento A",
            score: 0.97,
            poly: [
              [22, 44],
              [88, 44],
              [88, 66],
              [22, 66],
            ],
          },
        ],
      },
    ]);
    paddleMock.create.mockResolvedValue({ predict });
    mockCanvasContext();

    const { applyCachedOCR, repairTextLayerIfCorrupt } =
      await import("../../../features/pdf/ocr.js");
    const firstPage = createPage();
    const firstLayer = document.createElement("div");
    firstLayer.textContent = "original A";
    await repairTextLayerIfCorrupt({
      textLayer: firstLayer,
      page: firstPage,
      viewport: firstPage.getViewport({ scale: 1.5 }),
    });

    const secondPage = createPage();
    const secondLayer = document.createElement("div");
    secondLayer.textContent = "original B";
    expect(
      applyCachedOCR({
        page: secondPage,
        textLayer: secondLayer,
        viewport: secondPage.getViewport({ scale: 1.5 }),
      }),
    ).toBe(false);
    expect(secondLayer.textContent).toBe("original B");
  });

  it("no borra la capa original cuando el modelo no encuentra texto", async () => {
    const predict = vi.fn(async () => [{ items: [], metrics: { detectedBoxes: 0 } }]);
    paddleMock.create.mockResolvedValue({ predict });
    mockCanvasContext();

    const { repairTextLayerIfCorrupt } = await import("../../../features/pdf/ocr.js");
    const layer = document.createElement("div");
    layer.innerHTML = "<span>contenido original</span>";
    document.body.appendChild(layer);

    const page = createPage();
    const result = await repairTextLayerIfCorrupt({
      textLayer: layer,
      page,
      pageNumber: 1,
      viewport: page.getViewport({ scale: 1.5 }),
      force: true,
    });

    expect(result.repaired).toBe(false);
    expect(layer.textContent).toBe("contenido original");
    expect(layer.querySelector(".ocr-text-span")).toBeNull();
  });
});
