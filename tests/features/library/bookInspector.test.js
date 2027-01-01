import { describe, it, expect, vi } from "vite-plus/test";
import { inspectBookFile, inspectEpubFile } from "../../../features/library/bookInspector.js";

function makeSection(size) {
  return { size, load: vi.fn(), unload: vi.fn() };
}

function makeMeasurer(measure) {
  return {
    measure: vi.fn(measure),
    release: vi.fn(),
    destroy: vi.fn(),
  };
}

describe("bookInspector", () => {
  it("mide las páginas reales de un EPUB reflowable por sección", async () => {
    const sections = [makeSection(100), makeSection(300)];
    const measurer = makeMeasurer(async (section) => (section === sections[0] ? 2 : 5));
    const createMeasurer = vi.fn(() => measurer);
    const book = {
      metadata: { title: "Mi libro", author: "Ana" },
      sections,
    };

    const result = await inspectEpubFile(new File(["epub"], "libro.epub"), {
      makeBookImpl: vi.fn(async () => book),
      createMeasurer,
      measureLayout: { width: 800, height: 1200 },
    });

    expect(createMeasurer).toHaveBeenCalledWith({
      width: 800,
      height: 1200,
      fontSize: 100,
      fontStyle: "system",
    });
    expect(measurer.measure).toHaveBeenCalledTimes(2);
    expect(measurer.release).toHaveBeenCalled();
    expect(measurer.destroy).toHaveBeenCalled();
    expect(result).toMatchObject({
      title: "Mi libro",
      author: "Ana",
      totalPages: 7,
    });
  });

  it("mide con el tamaño de letra guardado y detecta dirección RTL japonesa", async () => {
    const sections = [makeSection(100)];
    const measurer = makeMeasurer(async () => 3);
    const createMeasurer = vi.fn(() => measurer);
    const book = {
      metadata: { title: "薬屋のひとりごと ２", language: ["ja"] },
      sections,
    };

    const result = await inspectEpubFile(new File(["epub"], "kusuriya.epub"), {
      makeBookImpl: vi.fn(async () => book),
      createMeasurer,
      measureLayout: { width: 900, height: 1200 },
      fontSize: 160,
    });

    expect(createMeasurer).toHaveBeenCalledWith({
      width: 900,
      height: 1200,
      fontSize: 160,
      fontStyle: "system",
      rtl: true,
    });
    expect(result.totalPages).toBe(3);
  });

  it("reenvía tamaño de letra y layout al inspeccionar un EPUB", async () => {
    const inspectEpub = vi.fn(async () => ({
      title: "Libro",
      author: "Autora",
      totalPages: 55,
      coverBlob: null,
      coverFailed: false,
    }));

    await inspectBookFile(new File(["epub"], "libro.epub"), {
      inspectPdf: vi.fn(),
      inspectEpub,
      measureLayout: { width: 800, height: 1100 },
      fontSize: 140,
    });

    expect(inspectEpub).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({
        format: "epub",
        docType: "epub",
        measureLayout: { width: 800, height: 1100 },
        fontSize: 140,
      }),
    );
  });

  it("estima las secciones no medidas a partir de las medidas y su tamaño", async () => {
    const sections = [makeSection(100), makeSection(200), makeSection(300)];
    const measurer = makeMeasurer(async (section) => {
      if (section === sections[0]) return 2;
      if (section === sections[1]) throw new Error("no se pudo medir");
      return null;
    });

    const result = await inspectEpubFile(new File(["epub"], "libro.epub"), {
      makeBookImpl: vi.fn(async () => ({ sections })),
      createMeasurer: vi.fn(() => measurer),
    });

    expect(result.totalPages).toBe(12);
  });

  it("usa el número de secciones en maquetación fija sin crear medidor", async () => {
    const createMeasurer = vi.fn();
    const sections = [makeSection(100), makeSection(200), makeSection(300)];

    const result = await inspectEpubFile(new File(["epub"], "comic.epub"), {
      makeBookImpl: vi.fn(async () => ({
        sections,
        rendition: { layout: "pre-paginated" },
      })),
      createMeasurer,
    });

    expect(createMeasurer).not.toHaveBeenCalled();
    expect(result.totalPages).toBe(3);
  });

  it("degrada al número de secciones o del spine si falla la medición", async () => {
    const sections = [makeSection(100), makeSection(200)];
    const createMeasurer = vi.fn(() => {
      throw new Error("medidor no disponible");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const measuredFailure = await inspectEpubFile(new File(["epub"], "libro.epub"), {
        makeBookImpl: vi.fn(async () => ({ sections })),
        createMeasurer,
      });
      expect(measuredFailure.totalPages).toBe(2);

      const spineOnly = await inspectEpubFile(new File(["epub"], "libro.epub"), {
        makeBookImpl: vi.fn(async () => ({ spine: [0, 1, 2, 3] })),
        createMeasurer,
      });
      expect(spineOnly.totalPages).toBe(4);
    } finally {
      warn.mockRestore();
    }
  });

  it("despacha inspección de PDF y EPUB y normaliza el total de páginas", async () => {
    const inspectPdf = vi.fn(async () => ({
      title: "Documento PDF",
      author: "Autor PDF",
      totalPages: 12.4,
      coverBlob: null,
      coverFailed: true,
    }));
    const inspectEpub = vi.fn(async () => ({
      title: "Libro EPUB",
      author: "Autora EPUB",
      totalPages: 42.6,
      coverBlob: null,
      coverFailed: false,
    }));

    const pdf = await inspectBookFile(new File(["pdf"], "documento.pdf"), {
      inspectPdf,
      inspectEpub,
    });
    expect(inspectPdf).toHaveBeenCalledTimes(1);
    expect(inspectEpub).not.toHaveBeenCalled();
    expect(pdf).toMatchObject({
      title: "Documento PDF",
      author: "Autor PDF",
      totalPages: 12,
    });

    const epub = await inspectBookFile(new File(["epub"], "libro.epub"), {
      inspectPdf,
      inspectEpub,
    });
    expect(inspectEpub).toHaveBeenCalledTimes(1);
    expect(epub).toMatchObject({
      title: "Libro EPUB",
      author: "Autora EPUB",
      totalPages: 43,
    });
  });
});
