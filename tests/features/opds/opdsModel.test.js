import { describe, it, expect } from "vite-plus/test";
import {
  OpdsError,
  deriveCatalogName,
  getFormatForLink,
  getFormatFromMediaType,
  normalizeCatalogUrl,
  parseOpdsFeed,
  resolveUrl,
} from "../../../features/opds/opdsModel.js";
import { extractDownloadFileName } from "../../../features/opds/opdsService.js";

const ATOM_FEED = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>urn:feed:root</id>
  <title>Biblioteca de ejemplo</title>
  <updated>2026-01-01T10:00:00Z</updated>
  <link rel="self" href="/opds" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>
  <entry>
    <id>nav-fiction</id>
    <title>Ficción</title>
    <link rel="subsection" href="/opds/fiction" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>
  </entry>
  <entry>
    <id>book-1</id>
    <title>Cuento de prueba</title>
    <author><name>Ana Pérez</name></author>
    <summary>Una historia breve.</summary>
    <updated>2026-01-02T00:00:00Z</updated>
    <link rel="http://opds-spec.org/acquisition" href="/books/cuento.epub" type="application/epub+zip"/>
  </entry>
</feed>`;

const JSON_FEED = {
  metadata: { title: "Catálogo JSON" },
  links: [{ rel: "self", href: "/opds.json", type: "application/opds+json" }],
  navigation: [
    {
      title: "Autores",
      href: "/authors",
      type: "application/opds+json",
    },
  ],
  publications: [
    {
      metadata: {
        title: "Libro JSON",
        author: { name: "Luis Gómez" },
        description: "Descripción del libro.",
      },
      links: [
        {
          rel: "http://opds-spec.org/acquisition/open-access",
          href: "/libros/libro.pdf",
          type: "application/pdf",
        },
      ],
    },
  ],
};

describe("opdsModel", () => {
  it("normaliza URLs, nombres y formatos de enlaces", () => {
    expect(normalizeCatalogUrl("localhost:8080/opds")).toBe("http://localhost:8080/opds");
    expect(normalizeCatalogUrl("opds.example.org/catalog")).toBe(
      "https://opds.example.org/catalog",
    );
    expect(() => normalizeCatalogUrl("")).toThrow(OpdsError);
    expect(() => normalizeCatalogUrl("ftp://example.org/opds")).toThrow("http");
    expect(deriveCatalogName("https://www.ejemplo.org/opds")).toBe("ejemplo.org");
    expect(resolveUrl("/libro.epub", "https://opds.example.org/catalog/")).toBe(
      "https://opds.example.org/libro.epub",
    );
    expect(getFormatFromMediaType("application/epub+zip; charset=utf-8")).toBe("epub");
    expect(getFormatFromMediaType("application/pdf")).toBe("pdf");
    expect(getFormatFromMediaType("text/plain")).toBe("");
    expect(getFormatForLink({ href: "/a/cuento.epub", type: "" })).toBe("epub");
    expect(getFormatForLink({ href: "/descargar", type: "application/pdf" })).toBe("pdf");
    expect(getFormatForLink({ href: "/descargar", type: "text/plain" })).toBe("");
  });

  it("interpreta feeds Atom OPDS con subcatálogos y libros descargables", () => {
    const feed = parseOpdsFeed(ATOM_FEED, {
      contentType: "application/atom+xml",
      baseUrl: "https://opds.ejemplo.org/opds/root",
    });
    expect(feed.title).toBe("Biblioteca de ejemplo");
    expect(feed.url).toBe("https://opds.ejemplo.org/opds/root");
    expect(feed.links[0].href).toBe("https://opds.ejemplo.org/opds");
    expect(feed.entries).toHaveLength(2);

    const nav = feed.entries.find((entry) => entry.id === "nav-fiction");
    expect(nav.kind).toBe("navigation");
    expect(nav.navigation[0].href).toBe("https://opds.ejemplo.org/opds/fiction");

    const book = feed.entries.find((entry) => entry.id === "book-1");
    expect(book.kind).toBe("publication");
    expect(book.author).toBe("Ana Pérez");
    expect(book.summary).toBe("Una historia breve.");
    expect(book.acquisitions).toHaveLength(1);
    expect(book.acquisitions[0]).toMatchObject({
      href: "https://opds.ejemplo.org/books/cuento.epub",
      format: "epub",
      formatLabel: "EPUB",
    });
  });

  it("interpreta feeds OPDS 2 en JSON", () => {
    const feed = parseOpdsFeed(JSON.stringify(JSON_FEED), {
      contentType: "application/opds+json; charset=utf-8",
      baseUrl: "https://opds.ejemplo.org/catalog.json",
    });
    expect(feed.title).toBe("Catálogo JSON");
    expect(feed.entries).toHaveLength(2);
    const nav = feed.entries.find((entry) => entry.title === "Autores");
    expect(nav.kind).toBe("navigation");
    expect(nav.navigation[0].href).toBe("https://opds.ejemplo.org/authors");
    const book = feed.entries.find((entry) => entry.title === "Libro JSON");
    expect(book.kind).toBe("publication");
    expect(book.author).toBe("Luis Gómez");
    expect(book.acquisitions[0]).toMatchObject({
      href: "https://opds.ejemplo.org/libros/libro.pdf",
      format: "pdf",
    });
  });

  it("rechaza contenido vacío, XML/JSON inválidos o feeds no OPDS", () => {
    expect(() => parseOpdsFeed("")).toThrow("vacío");
    expect(() => parseOpdsFeed("{roto", { contentType: "application/json" })).toThrow("JSON");
    expect(() => parseOpdsFeed('{"hola":1}', { contentType: "application/json" })).toThrow(
      "no es un catálogo",
    );
    expect(() => parseOpdsFeed("<html><body>x</body></html>", { contentType: "text/xml" })).toThrow(
      "no es un feed",
    );
  });

  it("extrae nombres de archivo desde Content-Disposition o URL", () => {
    expect(
      extractDownloadFileName({
        contentDisposition: "attachment; filename*=UTF-8''cuento%20final.epub",
        url: "https://x/libro",
        format: "epub",
      }),
    ).toBe("cuento final.epub");
    expect(
      extractDownloadFileName({
        contentDisposition: 'attachment; filename="capitulo.pdf"',
        format: "pdf",
      }),
    ).toBe("capitulo.pdf");
    expect(
      extractDownloadFileName({
        url: "https://x/descargar?id=1",
        title: "Mi: libro",
        format: "pdf",
      }),
    ).toBe("Mi libro.pdf");
  });
});

describe("opdsService helpers", () => {
  it("extrae nombres de archivo y conserva la extensión", () => {
    expect(extractDownloadFileName({ title: "Obra", format: "epub" })).toBe("Obra.epub");
  });
});
