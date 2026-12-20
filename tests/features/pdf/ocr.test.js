import { afterEach, describe, expect, it, vi } from "vite-plus/test";

describe("OCR de PDF", () => {
  afterEach(() => {
    delete window.Tesseract;
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("reconstruye texto y vuelve a proyectarlo al cambiar el zoom", async () => {
    vi.resetModules();
    const { applyCachedOCR, repairTextLayerIfCorrupt } =
      await import("../../../features/pdf/ocr.js");
    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "5\t1\t1\t1\t1\t1\t40\t80\t80\t40\t95\tHola",
    ].join("\n");
    const worker = {
      recognize: vi.fn(async () => ({ data: { tsv } })),
      terminate: vi.fn(async () => {}),
    };
    window.Tesseract = {
      createWorker: vi.fn(async () => worker),
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
      const data = new Uint8ClampedArray(this.width * this.height * 4);
      data.fill(255);
      return { getImageData: () => ({ data }), putImageData: vi.fn() };
    });

    const page = {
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
    const layer = document.createElement("div");
    layer.innerHTML = "<span>texto de fuente rota</span>";
    document.body.appendChild(layer);

    const result = await repairTextLayerIfCorrupt({
      textLayer: layer,
      page,
      viewport: page.getViewport({ scale: 1.5 }),
      force: true,
      languages: "spa+eng",
    });
    expect(result.repaired).toBe(true);
    expect(result.wordCount).toBe(1);
    expect(layer.textContent).toBe("Hola ");
    expect(layer.querySelector(".ocr-text-span").style.left).toBe("15px");
    expect(window.Tesseract.createWorker).toHaveBeenCalledWith(
      ["spa", "eng"],
      1,
      expect.objectContaining({ workerPath: expect.stringContaining("tesseract.js@7.0.0") }),
    );

    layer.replaceChildren();
    const zoomed = page.getViewport({ scale: 2 });
    expect(applyCachedOCR({ page, textLayer: layer, viewport: zoomed })).toBe(true);
    expect(layer.textContent).toBe("Hola ");
    expect(layer.querySelector(".ocr-text-span").style.left).toBe("20px");
    expect(worker.recognize).toHaveBeenCalledTimes(1);
  });

  it("no borra la capa original si no reconoce ninguna palabra", async () => {
    vi.resetModules();
    const { repairTextLayerIfCorrupt } = await import("../../../features/pdf/ocr.js");
    window.Tesseract = {
      createWorker: vi.fn(async () => ({
        recognize: vi.fn(async () => ({ data: { tsv: "" } })),
        terminate: vi.fn(async () => {}),
      })),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
      const data = new Uint8ClampedArray(this.width * this.height * 4);
      data.fill(255);
      return { getImageData: () => ({ data }), putImageData: vi.fn() };
    });
    const layer = document.createElement("div");
    layer.innerHTML = "<span>contenido original</span>";
    document.body.appendChild(layer);
    const page = {
      getViewport: ({ scale }) => ({
        scale,
        width: 80 * scale,
        height: 100 * scale,
        rotation: 0,
        convertToPdfPoint: (x, y) => [x / scale, y / scale],
        convertToViewportPoint: (x, y) => [x * scale, y * scale],
      }),
      render: () => ({ promise: Promise.resolve() }),
    };
    const result = await repairTextLayerIfCorrupt({
      textLayer: layer,
      page,
      viewport: page.getViewport({ scale: 1.5 }),
      force: true,
    });
    expect(result.repaired).toBe(false);
    expect(layer.textContent).toBe("contenido original");
  });
});
