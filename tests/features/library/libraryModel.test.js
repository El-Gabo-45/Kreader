import { describe, it, expect } from "vite-plus/test";
import {
  SUPPORTED_FORMATS,
  compareLibraryText,
  countLibraryFilters,
  extractBookMetadata,
  filterLibraryBooks,
  getBookInitials,
  getBookProgressInfo,
  getContinueReadingBook,
  getCoverPalette,
  getDocTypeForFormat,
  getFormatForFileName,
  getFormatLabel,
  getMimeTypeForFormat,
  getStatusLabel,
  getVisibleBooks,
  isSupportedBookName,
  makeBookId,
  normalizeMetadataValue,
  normalizeRelativePath,
  normalizeSearchText,
  progressFileFromBook,
  sanitizeCollectionName,
  sortLibraryBooks,
} from "../../../features/library/libraryModel.js";

describe("libraryModel: formatos y metadatos", () => {
  it("reconoce los formatos soportados y sus tipos", () => {
    expect(SUPPORTED_FORMATS).toEqual(
      expect.arrayContaining(["pdf", "epub", "mobi", "azw", "azw3", "fb2", "fbz", "cbz"]),
    );
    expect(getFormatForFileName("Libro.PDF")).toBe("pdf");
    expect(getFormatForFileName("novela.epub")).toBe("epub");
    expect(getFormatForFileName("comic.cbz")).toBe("cbz");
    expect(getFormatForFileName("libro.fb2.zip")).toBe("fbz");
    expect(getFormatForFileName("notas.txt")).toBe("");
    expect(getFormatForFileName("sin-extension")).toBe("");
    expect(isSupportedBookName("cuento.mobi")).toBe(true);
    expect(isSupportedBookName("imagen.png")).toBe(false);
    expect(getDocTypeForFormat("pdf")).toBe("pdf");
    expect(getDocTypeForFormat("epub")).toBe("epub");
    expect(getDocTypeForFormat("cbz")).toBe("epub");
    expect(getFormatLabel("azw3")).toBe("AZW3");
    expect(getFormatLabel("")).toBe("");
    expect(getMimeTypeForFormat("pdf")).toBe("application/pdf");
    expect(getMimeTypeForFormat("desconocido")).toBe("");
  });

  it("normaliza textos de metadatos y elige idioma preferente", () => {
    expect(normalizeMetadataValue("  Hola   mundo ")).toBe("Hola mundo");
    expect(normalizeMetadataValue({ en: "English", es: "Español" })).toBe("Español");
    expect(normalizeMetadataValue({ en: "English", fr: "Français" })).toBe("English");
    expect(normalizeMetadataValue([{ name: "Ana" }, { name: "Luis" }])).toBe("Ana");
    expect(normalizeMetadataValue(null)).toBe("");

    const metadata = extractBookMetadata(
      {
        title: { es: "Cien años de soledad", en: "One Hundred Years" },
        author: [
          { name: "Gabriel García Márquez" },
          { name: "gabriel garcía márquez" },
          { name: "Otro" },
        ],
      },
      { fileName: "libro.epub" },
    );
    expect(metadata.title).toBe("Cien años de soledad");
    expect(metadata.author).toBe("Gabriel García Márquez, Otro");
  });

  it("usa el nombre del archivo como título de respaldo", () => {
    expect(extractBookMetadata(null, { fileName: "Mi_libro_favorito.fb2.zip" }).title).toBe(
      "Mi libro favorito",
    );
    expect(extractBookMetadata({ title: "libro.epub" }, { fileName: "libro.epub" }).title).toBe(
      "libro",
    );
    expect(extractBookMetadata({}, { fileName: "" }).title).toBe("Sin título");
    expect(extractBookMetadata({ author: "Autora" }, { fileName: "x.pdf" })).toEqual({
      title: "x",
      author: "Autora",
    });
  });

  it("sanea nombres de colección y rutas relativas", () => {
    expect(sanitizeCollectionName("  Ciencia   ficción  ")).toBe("Ciencia ficción");
    expect(sanitizeCollectionName("a\u0000b\nc")).toBe("ab c");
    expect(sanitizeCollectionName("x".repeat(100))).toHaveLength(60);
    expect(sanitizeCollectionName("   ")).toBe("");
    expect(normalizeRelativePath("\\carpeta\\sub/./libro.pdf")).toBe("carpeta/sub/libro.pdf");
    expect(normalizeRelativePath("../a/../b.pdf")).toBe("a/b.pdf");
    expect(makeBookId("src1", "carpeta/libro.pdf")).toBe("src1::carpeta/libro.pdf");
    expect(progressFileFromBook({ fileName: "a.pdf", fileSize: 12, lastModified: 34 })).toEqual({
      name: "a.pdf",
      size: 12,
      lastModified: 34,
    });
  });
});

describe("libraryModel: progreso, búsqueda y orden", () => {
  const books = [
    {
      id: "1",
      title: "Árboles de España",
      author: "Ana Pérez",
      fileName: "arboles.pdf",
      addedAt: 100,
      lastOpenedAt: 300,
      favorite: true,
      collectionIds: ["c1"],
      progressInfo: getBookProgressInfo(
        { totalPages: 10, lastOpenedAt: 300 },
        { page: 6, fraction: 0.5 },
      ),
    },
    {
      id: "2",
      title: "Zorro veloz",
      author: "Bruno Díaz",
      fileName: "zorro.epub",
      addedAt: 300,
      lastOpenedAt: 200,
      favorite: false,
      collectionIds: [],
      progressInfo: getBookProgressInfo({ totalPages: 100 }, { page: 101, fraction: 1 }),
    },
    {
      id: "3",
      title: "Cuentos cortos",
      author: "Carla Ruiz",
      fileName: "cuentos.mobi",
      addedAt: 200,
      lastOpenedAt: null,
      favorite: false,
      collectionIds: ["c1"],
      progressInfo: getBookProgressInfo({ totalPages: 20 }, { page: 1 }),
    },
  ];

  it("calcula estado y porcentaje con fracción o páginas", () => {
    expect(getBookProgressInfo({ totalPages: 10 }, { page: 1 }).status).toBe("unread");
    expect(getBookProgressInfo({ totalPages: 10 }, { page: 1, fraction: 0.25 })).toMatchObject({
      percent: 0.25,
      percentLabel: 25,
      status: "reading",
    });
    expect(getBookProgressInfo({ totalPages: 10, lastOpenedAt: 1 }, { page: 1 })).toMatchObject({
      percent: 0,
      status: "reading",
    });
    expect(getBookProgressInfo({ totalPages: 10 }, { page: 6 })).toMatchObject({
      percentLabel: 56,
      status: "reading",
    });
    expect(getBookProgressInfo({ totalPages: 10 }, { page: 10 })).toMatchObject({
      percent: 1,
      status: "finished",
      finished: true,
    });
    expect(getBookProgressInfo({ totalPages: 10 }, { fraction: 0.999 })).toMatchObject({
      status: "finished",
    });
    expect(getBookProgressInfo({ totalPages: 1 }, { page: 2 })).toMatchObject({
      status: "reading",
    });
    expect(getBookProgressInfo({ totalPages: null }, { page: 1 })).toEqual({
      percent: 0,
      percentLabel: 0,
      status: "unread",
      finished: false,
      started: false,
    });
    expect(getStatusLabel("reading")).toBe("Leyendo");
    expect(getStatusLabel("finished")).toBe("Terminado");
    expect(getStatusLabel("unread")).toBe("Sin leer");
    expect(getStatusLabel("otro")).toBe("Sin leer");
  });

  it("normaliza búsqueda sin acentos ni mayúsculas", () => {
    expect(normalizeSearchText("  ÁRBOLES  Ñandú ")).toBe("arboles nandu");
    expect(compareLibraryText("libro 2", "libro 10")).toBeLessThan(0);
  });

  it("filtra por búsqueda, estado, favoritos y colecciones", () => {
    expect(filterLibraryBooks(books, { search: "arboles" }).map((b) => b.id)).toEqual(["1"]);
    expect(filterLibraryBooks(books, { search: "PEREZ" }).map((b) => b.id)).toEqual(["1"]);
    expect(filterLibraryBooks(books, { filter: "reading" }).map((b) => b.id)).toEqual(["1"]);
    expect(filterLibraryBooks(books, { filter: "favorites" }).map((b) => b.id)).toEqual(["1"]);
    expect(
      filterLibraryBooks(books, { filter: "collections", collectionId: "c1" }).map((b) => b.id),
    ).toEqual(["1", "3"]);
    expect(filterLibraryBooks(books, { filter: "collections", collectionId: null })).toHaveLength(
      3,
    );
    expect(filterLibraryBooks(books, { filter: "all", search: "inexistente" })).toEqual([]);
  });

  it("ordena según el criterio elegido", () => {
    expect(sortLibraryBooks(books, "recent").map((b) => b.id)).toEqual(["1", "2", "3"]);
    expect(sortLibraryBooks(books, "title").map((b) => b.id)).toEqual(["1", "3", "2"]);
    expect(sortLibraryBooks(books, "author").map((b) => b.id)).toEqual(["1", "2", "3"]);
    expect(sortLibraryBooks(books, "progress").map((b) => b.id)).toEqual(["2", "1", "3"]);
    expect(sortLibraryBooks(books, "added").map((b) => b.id)).toEqual(["2", "3", "1"]);
    expect(getVisibleBooks(books, { filter: "favorites", sort: "title" }).map((b) => b.id)).toEqual(
      ["1"],
    );
  });

  it("cuenta filtros y elige el libro para continuar leyendo", () => {
    expect(countLibraryFilters(books)).toEqual({ all: 3, reading: 1, favorites: 1 });
    expect(getContinueReadingBook(books)?.id).toBe("1");
    expect(getContinueReadingBook([books[2]])).toBe(null);
  });

  it("genera iniciales y paletas estables para portadas", () => {
    expect(getBookInitials("cien años de soledad")).toBe("CA");
    expect(getBookInitials("  ")).toBe("?");
    const first = getCoverPalette("Cien años de soledad");
    const second = getCoverPalette("Cien años de soledad");
    expect(first).toEqual(second);
    expect(first.hue).toBeGreaterThanOrEqual(0);
    expect(first.hue).toBeLessThan(360);
    expect(first.secondHue).toBeGreaterThanOrEqual(0);
    expect(first.secondHue).toBeLessThan(360);
  });
});
