import { describe, it, expect, vi } from "vite-plus/test";
import {
  calculateColumnLayout,
  calculatePageCount,
  createEpubPageMeasurer,
  writeSectionMarkup,
} from "../../../features/epub/epubPageMeasurer.js";

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const EPUB_NS = "http://www.idpf.org/2007/ops";

describe("epubPageMeasurer", () => {
  it("calcula el ancho de columna y el hueco igual que el paginador de foliate", () => {
    const twoColumns = calculateColumnLayout({
      size: 916.0625,
      maxInlineSize: 720,
      maxColumnCount: 2,
      gapPercent: 0.07,
    });
    expect(twoColumns.divisor).toBe(2);
    expect(twoColumns.gap).toBeCloseTo(68.95, 2);
    expect(twoColumns.columnWidth).toBe(389);

    const oneColumn = calculateColumnLayout({
      size: 600,
      maxInlineSize: 720,
      maxColumnCount: 2,
      gapPercent: 0.07,
    });
    expect(oneColumn.divisor).toBe(1);
    expect(oneColumn.gap).toBeCloseTo(45.16, 2);
    expect(oneColumn.columnWidth).toBe(554);

    expect(calculateColumnLayout({ size: 0, gapPercent: 2 })).toEqual({
      gap: 0,
      divisor: 1,
      columnWidth: 1,
    });
  });

  it("calcula páginas reales en modo horizontal, RTL y vertical", () => {
    const rootRect = { left: 0, top: 0, right: 900, bottom: 500, width: 900, height: 500 };

    expect(
      calculatePageCount({
        contentRect: { left: 20, top: 0, right: 1900, bottom: 500, width: 1880, height: 500 },
        rootRect,
        size: 900,
      }),
    ).toBe(3);

    expect(
      calculatePageCount({
        contentRect: { left: -1000, top: 0, right: 880, bottom: 500, width: 1880, height: 500 },
        rootRect,
        rtl: true,
        size: 900,
      }),
    ).toBe(3);

    expect(
      calculatePageCount({
        contentRect: { left: 0, top: 0, right: 500, bottom: 2400, width: 500, height: 2400 },
        rootRect,
        vertical: true,
        size: 1000,
      }),
    ).toBe(3);

    expect(calculatePageCount({ contentRect: null, rootRect, size: 900 })).toBe(1);
    expect(calculatePageCount({ contentRect: { width: 0 }, rootRect, size: 900 })).toBe(1);
  });

  it("conserva los namespaces XHTML/EPUB al importar el marcado de una sección", () => {
    const doc = document.implementation.createHTMLDocument("medidor");
    const markup = `<?xml version="1.0" encoding="utf-8"?>
      <html xmlns="${XHTML_NS}" xmlns:epub="${EPUB_NS}">
        <head><title>Capítulo</title></head>
        <body><section epub:type="chapter"><p>Hola mundo</p></section></body>
      </html>`;

    writeSectionMarkup(doc, markup);

    const section = doc.querySelector("section");
    expect(section?.namespaceURI).toBe(XHTML_NS);
    expect(section?.getAttributeNS(EPUB_NS, "type")).toBe("chapter");
    expect(doc.body.textContent).toContain("Hola mundo");
  });

  it("usa el parser HTML como respaldo cuando el marcado no es XHTML válido", () => {
    const doc = document.implementation.createHTMLDocument("medidor");
    writeSectionMarkup(doc, "<html><body><p>Hola<br>mundo</body></html>");

    const paragraph = doc.querySelector("p");
    expect(paragraph?.textContent).toContain("Hola");
    expect(paragraph?.querySelector("br")).not.toBeNull();
  });

  it("libera la sección cargada una sola vez al destruir el medidor durante la carga", async () => {
    let resolveLoad;
    const loadPromise = new Promise((resolve) => {
      resolveLoad = resolve;
    });
    const section = {
      load: vi.fn(() => loadPromise),
      unload: vi.fn(),
    };
    const measurer = createEpubPageMeasurer({ width: 600, height: 400 });

    const pending = measurer.measure(section);
    expect(section.load).toHaveBeenCalledTimes(1);
    measurer.destroy();
    resolveLoad("blob:sec-1");
    await expect(pending).resolves.toBeNull();
    expect(section.unload).toHaveBeenCalledTimes(1);

    measurer.release();
    measurer.destroy();
    expect(section.unload).toHaveBeenCalledTimes(1);
  });

  it("libera la sección al terminar la medición y no vuelve a descargarla", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        text: async () =>
          '<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><p>Hola</p></body></html>',
      })),
    );
    const section = {
      load: vi.fn(async () => "blob:sec-1"),
      unload: vi.fn(),
    };
    const measurer = createEpubPageMeasurer({ width: 600, height: 400 });

    try {
      await measurer.measure(section);
      measurer.release();
      expect(section.unload).toHaveBeenCalledTimes(1);
      measurer.release();
      expect(section.unload).toHaveBeenCalledTimes(1);
    } finally {
      measurer.destroy();
      vi.unstubAllGlobals();
    }
    expect(section.unload).toHaveBeenCalledTimes(1);
  });
});
