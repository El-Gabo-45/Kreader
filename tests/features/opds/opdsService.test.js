import { describe, it, expect, vi } from "vite-plus/test";
import { OpdsError } from "../../../features/opds/opdsModel.js";
import { createOpdsService, extractDownloadFileName } from "../../../features/opds/opdsService.js";
import { loadOpdsCatalogs, saveOpdsCatalogs } from "../../../features/opds/opdsStore.js";

function createMemoryStorage() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function makeResponse({
  url = "https://opds.example/catalog",
  text = "",
  blob = null,
  type = "",
  status = 200,
  ok = true,
  headers = {},
} = {}) {
  const normalized = {};
  for (const [key, value] of Object.entries(headers)) normalized[key.toLowerCase()] = value;
  return {
    ok,
    status,
    url,
    headers: { get: (name) => normalized[String(name).toLowerCase()] ?? null },
    text: async () => text,
    blob: async () => blob || new Blob([text], { type }),
  };
}

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Catálogo de prueba</title>
  <entry>
    <id>libro-1</id>
    <title>Novela</title>
    <link rel="http://opds-spec.org/acquisition" href="/files/novela.epub" type="application/epub+zip"/>
  </entry>
</feed>`;

describe("opdsService", () => {
  it("carga un feed remoto resolviendo enlaces relativos contra la URL final", async () => {
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        url: "https://opds.example/feeds/root",
        text: ATOM,
        headers: { "content-type": "application/atom+xml" },
      }),
    );
    const service = createOpdsService({ fetchImpl });
    const feed = await service.loadFeed("https://opds.example/opds");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://opds.example/opds",
      expect.objectContaining({
        headers: expect.objectContaining({ Accept: expect.stringContaining("opds+json") }),
      }),
    );
    expect(feed.title).toBe("Catálogo de prueba");
    expect(feed.entries[0].acquisitions[0].href).toBe("https://opds.example/files/novela.epub");
  });

  it("convierte errores de red/CORS y HTTP en mensajes claros", async () => {
    const network = createOpdsService({
      fetchImpl: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });
    await expect(network.loadFeed("https://opds.example/opds")).rejects.toMatchObject({
      name: "OpdsError",
      code: "network",
      message: expect.stringContaining("CORS"),
    });

    const http = createOpdsService({
      fetchImpl: vi.fn(async () => makeResponse({ ok: false, status: 404 })),
    });
    await expect(http.loadFeed("https://opds.example/opds")).rejects.toMatchObject({
      code: "http",
      message: expect.stringContaining("404"),
    });
    await expect(http.loadFeed("ftp://opds.example/opds")).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("descarga un libro, determina el nombre y lo importa a la biblioteca", async () => {
    const pdfBlob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    const fetchImpl = vi.fn(async () =>
      makeResponse({
        url: "https://opds.example/files/descarga",
        blob: pdfBlob,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="novela.pdf"',
        },
      }),
    );
    const importFiles = vi.fn(async () => ({ added: 1, updated: 0, skipped: 0, ignored: 0 }));
    const service = createOpdsService({ fetchImpl, importFiles, now: () => 777 });
    const entry = {
      id: "libro-1",
      title: "Novela",
      acquisitions: [
        {
          href: "https://opds.example/files/descarga",
          type: "application/pdf",
          format: "pdf",
        },
      ],
    };

    const file = await service.downloadEntry(entry);
    expect(file.name).toBe("novela.pdf");
    expect(file.type).toBe("application/pdf");
    expect(file.lastModified).toBe(777);

    const result = await service.importEntry(entry, entry.acquisitions[0], {
      catalogName: "Mi catálogo",
    });
    expect(importFiles).toHaveBeenCalledTimes(1);
    const [files, options] = importFiles.mock.calls[0];
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("novela.pdf");
    expect(options).toEqual({ createSource: true, rootName: "Mi catálogo" });
    expect(result).toMatchObject({ added: 1, updated: 0, skipped: 0, ignored: 0 });
  });

  it("rechaza enlaces sin descarga o formatos no soportados", async () => {
    const service = createOpdsService({ fetchImpl: vi.fn() });
    await expect(service.downloadEntry({ title: "Nada" })).rejects.toMatchObject({
      code: "invalid",
    });

    const unknown = createOpdsService({
      fetchImpl: vi.fn(async () =>
        makeResponse({
          url: "https://opds.example/file.bin",
          blob: new Blob(["bin"]),
          headers: { "content-type": "application/octet-stream" },
        }),
      ),
    });
    await expect(
      unknown.downloadEntry({
        title: "Binario",
        acquisitions: [{ href: "https://opds.example/file.bin", type: "", format: "" }],
      }),
    ).rejects.toMatchObject({ code: "unsupported" });
  });

  it("abre catálogos locales OPDS sin red", async () => {
    const service = createOpdsService({ fetchImpl: vi.fn() });
    const file = {
      name: "local.xml",
      type: "application/atom+xml",
      text: async () => ATOM,
    };
    const feed = await service.loadLocalFeed(file);
    expect(feed.title).toBe("Catálogo de prueba");
    expect(feed.entries[0].title).toBe("Novela");
    await expect(service.loadLocalFeed(null)).rejects.toBeInstanceOf(OpdsError);
  });
});

describe("opdsStore", () => {
  it("guarda catálogos normalizados, sin duplicados y tolerando datos corruptos", () => {
    const storage = createMemoryStorage();
    expect(loadOpdsCatalogs(storage)).toEqual([]);
    storage.setItem("kreader:opds-catalogs-v1", "roto");
    expect(loadOpdsCatalogs(storage)).toEqual([]);

    const saved = saveOpdsCatalogs(
      [
        { id: "a", name: "Uno", url: "opds.example/uno", addedAt: 10 },
        { id: "b", name: "Duplicado", url: "https://opds.example/uno", addedAt: 20 },
        { id: "c", name: "", url: "https://www.dos.example/catalogo", addedAt: 30 },
        { id: "d", name: "Mal", url: "ftp://mal" },
        { id: "", name: "Sin id", url: "https://tres.example" },
      ],
      storage,
    );
    expect(saved).toEqual([
      { id: "a", name: "Uno", url: "https://opds.example/uno", addedAt: 10 },
      { id: "c", name: "www.dos.example", url: "https://www.dos.example/catalogo", addedAt: 30 },
    ]);
    expect(loadOpdsCatalogs(storage)).toEqual(saved);
  });
});

describe("opdsModel: extractDownloadFileName", () => {
  it("sanea títulos sin nombre de archivo", () => {
    expect(extractDownloadFileName({ title: "A/B:C*D?", format: "epub" })).toBe("A B C D.epub");
  });
});
