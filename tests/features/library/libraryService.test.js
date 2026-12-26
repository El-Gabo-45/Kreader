import { describe, it, expect, vi } from "vite-plus/test";
import { createLibraryStore } from "../../../features/library/libraryStore.js";
import { createLibraryService, LibraryError } from "../../../features/library/libraryService.js";

function makeFile(name, content = "contenido", options = {}) {
  return new File([content], name, {
    type: options.type || "application/pdf",
    lastModified: options.lastModified ?? 100,
  });
}

function makeFileHandle(name, file) {
  return { kind: "file", name, getFile: async () => file };
}

function makeDirHandle(name, children = [], options = {}) {
  return Object.assign(Object.create({ fakeHandle: true }), {
    kind: "directory",
    name,
    children,
    async *entries() {
      for (const child of this.children) yield [child.name, child];
    },
    async getDirectoryHandle(target) {
      const child = this.children.find((item) => item.kind === "directory" && item.name === target);
      if (!child) throw new Error(`No existe la carpeta ${target}`);
      return child;
    },
    async getFileHandle(target) {
      const child = this.children.find((item) => item.kind === "file" && item.name === target);
      if (!child) throw new Error(`No existe el archivo ${target}`);
      return child;
    },
    ...options,
  });
}

function readText(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("No se pudo leer el blob"));
    reader.readAsText(blob);
  });
}

function defaultInspector(file) {
  const base = file.name.replace(/\.[^.]+$/, "");
  return {
    title: `Título ${base}`,
    author: "Autora de prueba",
    totalPages: file.name.endsWith(".pdf") ? 12 : null,
    coverBlob: file.name.includes("cover") ? new Blob(["cover"], { type: "image/jpeg" }) : null,
  };
}

function setup({ inspectBook = vi.fn(defaultInspector), now } = {}) {
  const store = createLibraryStore({ indexedDB: null });
  let counter = 0;
  let clock = 5000;
  const service = createLibraryService({
    store,
    inspectBook,
    now: now || (() => (clock += 10)),
    createId: (prefix) => `${prefix}-${(counter += 1)}`,
  });
  return { store, service, inspectBook };
}

describe("libraryService: colecciones, favoritos y estado", () => {
  it("crea, valida y elimina colecciones actualizando los libros", async () => {
    const { service, store } = setup();
    await expect(service.createCollection("   ")).rejects.toMatchObject({ code: "invalid" });

    const first = await service.createCollection("  Ciencia ficción ");
    expect(first.name).toBe("Ciencia ficción");
    await expect(service.createCollection("ciencia ficción")).rejects.toMatchObject({
      code: "duplicate",
    });
    await expect(service.createCollection("viajes")).resolves.toMatchObject({ name: "viajes" });

    await store.putBook({ id: "b1", title: "Uno", collectionIds: [first.id, "otra"] });
    await store.putBook({ id: "b2", title: "Dos", collectionIds: ["otra"] });
    expect(await service.deleteCollection(first.id)).toEqual({ updatedBooks: 1 });
    expect((await store.getBook("b1")).collectionIds).toEqual(["otra"]);
    expect((await service.loadState()).collections.map((c) => c.id)).toHaveLength(1);
  });

  it("alterna favoritos y asigna solo colecciones existentes", async () => {
    const { service, store } = setup();
    const collection = await service.createCollection("Lista");
    await store.putBook({ id: "b1", title: "Uno", favorite: false, collectionIds: [] });

    expect((await service.toggleFavorite("b1")).favorite).toBe(true);
    expect((await service.toggleFavorite("b1")).favorite).toBe(false);
    expect((await service.toggleFavorite("b1", true)).favorite).toBe(true);
    await expect(service.toggleFavorite("no-existe")).rejects.toBeInstanceOf(LibraryError);

    const updated = await service.setBookCollections("b1", [collection.id, collection.id, "x"]);
    expect(updated.collectionIds).toEqual([collection.id]);
    await expect(service.setBookCollections("no-existe", [])).rejects.toMatchObject({
      code: "missing",
    });
  });

  it("pasa el zoom y layout guardados al inspector y actualiza el total de páginas del libro", async () => {
    const inspectBook = vi.fn(defaultInspector);
    const store = createLibraryStore({ indexedDB: null });
    const service = createLibraryService({
      store,
      inspectBook,
      getInspectOptions: () => ({ fontSize: 160, measureLayout: { width: 900, height: 1200 } }),
      now: () => 1000,
      createId: (prefix) => `${prefix}-1`,
    });
    const file = makeFile("libro.epub", "contenido", { type: "application/epub+zip" });
    await service.importFiles([file], { createSource: true, rootName: "Mis libros" });
    expect(inspectBook).toHaveBeenCalledWith(
      file,
      expect.objectContaining({
        format: "epub",
        docType: "epub",
        fileName: "libro.epub",
        fontSize: 160,
        measureLayout: { width: 900, height: 1200 },
      }),
    );

    const updated = await service.updateBookTotalPages(file, 328);
    expect(updated?.totalPages).toBe(328);
    expect((await service.loadState()).books[0].totalPages).toBe(328);
    expect(await service.updateBookTotalPages(file, 0)).toBe(null);
  });

  it("registra la apertura de libros por id o por archivo", async () => {
    const { service, store } = setup();
    await store.putBook({
      id: "b1",
      title: "Uno",
      fileName: "uno.pdf",
      fileSize: 10,
      lastModified: 20,
    });
    const first = await service.markBookOpened("b1");
    expect(first.lastOpenedAt).toBeGreaterThan(0);
    expect(await service.markBookOpened("no-existe")).toBe(null);

    const file = new File(["1234567890"], "uno.pdf", { lastModified: 20 });
    const updated = await service.notifyFileOpened(file);
    expect(updated.lastOpenedAt).toBeGreaterThanOrEqual(first.lastOpenedAt);
    expect(await service.notifyFileOpened({ name: "otro.pdf", size: 1, lastModified: 1 })).toBe(
      null,
    );
    expect(await service.notifyFileOpened(null)).toBe(null);

    const loose = new File(["abcdefghij"], "uno.pdf", { lastModified: 99 });
    expect((await service.findBookForFile(loose))?.id).toBe("b1");
  });

  it("registra automáticamente en la biblioteca un PDF abierto fuera de ella", async () => {
    const { service } = setup();
    const file = makeFile("externo.pdf", "contenido externo", {
      lastModified: 77,
      type: "application/pdf",
    });

    const book = await service.notifyFileOpened(file);
    expect(book).toMatchObject({
      fileName: "externo.pdf",
      fileSize: file.size,
      lastModified: 77,
      format: "pdf",
      docType: "pdf",
      lastOpenedAt: expect.any(Number),
    });

    const { books, sources } = await service.loadState();
    expect(books).toHaveLength(1);
    expect(books[0].id).toBe(book.id);
    expect(sources).toHaveLength(1);
    expect(sources[0].kind).toBe("files");
    expect(await readText(await service.getBookFile(book.id))).toBe("contenido externo");

    const second = await service.notifyFileOpened(
      makeFile("otro.pdf", "otro contenido", { lastModified: 88, type: "application/pdf" }),
    );
    expect(second?.fileName).toBe("otro.pdf");
    const state = await service.loadState();
    expect(state.books).toHaveLength(2);
    expect(state.sources).toHaveLength(1);
    expect(await service.notifyFileOpened(makeFile("notas.txt"))).toBe(null);
  });
});

describe("libraryService: importación de archivos", () => {
  it("importa libros compatibles, guarda copias y omite archivos no soportados", async () => {
    const { service, store, inspectBook } = setup();
    const pdf = makeFile("portada-cover.pdf", "pdf-content", {
      lastModified: 11,
      type: "application/pdf",
    });
    const epub = makeFile("novela.epub", "epub-content", {
      lastModified: 22,
      type: "application/epub+zip",
    });
    Object.defineProperty(pdf, "webkitRelativePath", { value: "Estanteria/sub/portada-cover.pdf" });
    Object.defineProperty(epub, "webkitRelativePath", { value: "Estanteria/novela.epub" });
    const notes = makeFile("notas.txt", "texto");

    const result = await service.importFiles([pdf, epub, notes], {
      createSource: true,
      rootName: "Estanteria",
      onProgress: vi.fn(),
    });
    expect(result).toMatchObject({ added: 2, updated: 0, skipped: 0, ignored: 1 });
    expect(result.source).toMatchObject({ kind: "files", name: "Estanteria" });
    expect(inspectBook).toHaveBeenCalledTimes(2);

    const books = (await service.loadState()).books;
    expect(books.map((book) => book.relativePath)).toEqual([
      "sub/portada-cover.pdf",
      "novela.epub",
    ]);
    const pdfBook = books.find((book) => book.relativePath === "sub/portada-cover.pdf");
    expect(pdfBook).toMatchObject({
      title: "Título portada-cover",
      author: "Autora de prueba",
      totalPages: 12,
      docType: "pdf",
      format: "pdf",
      favorite: false,
      collectionIds: [],
    });
    expect(pdfBook.coverUpdatedAt).toBeGreaterThan(0);
    expect(await service.getCover(pdfBook.id)).toBeInstanceOf(Blob);

    const restored = await service.getBookFile(pdfBook.id);
    expect(restored.name).toBe("portada-cover.pdf");
    expect(restored.size).toBe(pdf.size);
    expect(restored.lastModified).toBe(11);
    expect(await readText(restored)).toBe("pdf-content");
    expect((await store.getStoredFile(pdfBook.id)).blob).toBeInstanceOf(Blob);

    const second = await service.importFiles([pdf, epub], {
      rootName: "Estanteria",
      createSource: true,
    });
    expect(second).toMatchObject({ added: 0, updated: 0, skipped: 2 });
    expect((await service.loadState()).sources).toHaveLength(1);

    const changed = makeFile("novela.epub", "epub-content-plus", { lastModified: 33 });
    Object.defineProperty(changed, "webkitRelativePath", { value: "Estanteria/novela.epub" });
    const third = await service.importFiles([changed], {
      rootName: "Estanteria",
      createSource: true,
    });
    expect(third).toMatchObject({ added: 0, updated: 1, skipped: 0 });
    expect(await readText(await service.getBookFile(books[1].id))).toBe("epub-content-plus");
  });

  it("devuelve resultado vacío si no hay archivos compatibles y respeta sourceId", async () => {
    const { service, inspectBook } = setup();
    const empty = await service.importFiles([makeFile("foto.png")]);
    expect(empty).toEqual({ source: null, added: 0, updated: 0, skipped: 0, ignored: 1 });
    expect(inspectBook).not.toHaveBeenCalled();

    const existing = await service.importFiles([makeFile("uno.pdf")], {
      sourceId: "src-fijo",
      sourceName: "Mi fuente",
    });
    expect(existing.source).toMatchObject({ id: "src-fijo", name: "Mi fuente" });
    const second = await service.importFiles([makeFile("dos.pdf")], { rootName: "vacia" });
    expect(second.source.id).not.toBe("src-fijo");
    const custom = await service.importFiles([makeFile("tres.pdf")], { sourceId: "src-fijo" });
    expect(custom.source.id).toBe("src-fijo");
  });
});

describe("libraryService: carpetas, escaneo incremental y permisos", () => {
  it("añade una carpeta, reutiliza la fuente y poda libros eliminados", async () => {
    const firstFile = makeFile("uno.pdf", "uno", { lastModified: 1 });
    const secondFile = makeFile("dos.epub", "dos", {
      lastModified: 2,
      type: "application/epub+zip",
    });
    const handle = makeDirHandle("Mi carpeta", [
      makeFileHandle("uno.pdf", firstFile),
      makeDirHandle("sub", [makeFileHandle("dos.epub", secondFile)]),
    ]);
    const { service } = setup();
    const progress = vi.fn();

    const result = await service.addDirectoryHandle(handle, { onProgress: progress });
    expect(result).toMatchObject({
      added: 2,
      updated: 0,
      removed: 0,
      skipped: 0,
      needsPermission: false,
    });
    expect(result.source).toMatchObject({
      kind: "directory",
      name: "Mi carpeta",
      permission: "granted",
    });
    expect(progress).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "discover", sourceId: result.source.id }),
    );
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ phase: "inspect", total: 2 }));

    const books = (await service.loadState()).books;
    expect(books.map((book) => book.relativePath).sort()).toEqual(["sub/dos.epub", "uno.pdf"]);
    const uno = books.find((book) => book.relativePath === "uno.pdf");
    await service.toggleFavorite(uno.id);
    const opened = await service.getBookFile(uno.id);
    expect(await readText(opened)).toBe("uno");

    const again = await service.addDirectoryHandle(handle);
    expect(again.source.id).toBe(result.source.id);
    expect(again).toMatchObject({ added: 0, updated: 0, removed: 0, skipped: 2 });

    handle.children = [makeFileHandle("uno.pdf", firstFile)];
    const third = await service.scanSource(again.source);
    expect(third).toMatchObject({ added: 0, updated: 0, removed: 1, skipped: 1 });
    const remaining = (await service.loadState()).books;
    expect(remaining.map((book) => book.relativePath)).toEqual(["uno.pdf"]);
    expect(remaining[0].favorite).toBe(true);
  });

  it("informa cuando falta permiso y permite reconectar de forma interactiva", async () => {
    let permission = "prompt";
    const requestPermission = vi.fn(async () => {
      permission = "granted";
      return "granted";
    });
    const handle = makeDirHandle("Permisos", [makeFileHandle("uno.pdf", makeFile("uno.pdf"))], {
      queryPermission: vi.fn(async () => permission),
      requestPermission,
    });
    const { service, store } = setup();
    const granted = await service.addDirectoryHandle(handle);
    expect(granted.added).toBe(1);

    permission = "prompt";
    const pending = await service.scanSource(granted.source);
    expect(pending).toMatchObject({ needsPermission: true, added: 0, updated: 0, removed: 0 });
    expect((await store.getSource(granted.source.id)).permission).toBe("prompt");
    expect(requestPermission).toHaveBeenCalledTimes(1);

    const reconnect = await service.scanSource(pending.source, { interactivePermission: true });
    expect(reconnect.needsPermission).toBe(false);
    expect(reconnect.skipped).toBe(1);
    expect(requestPermission).toHaveBeenCalledTimes(2);

    permission = "denied";
    const denied = await service.scanSource(reconnect.source, { interactivePermission: true });
    expect(denied.needsPermission).toBe(true);
    await expect(service.addDirectoryHandle(handle)).rejects.toMatchObject({ code: "permission" });
    await expect(service.addDirectoryHandle({ kind: "file" })).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("conserva metadatos, portada, favoritos y colecciones si falla la inspección al actualizar", async () => {
    let fail = false;
    const inspectBook = vi.fn((file) => {
      if (fail) throw new Error("inspección fallida");
      return defaultInspector(file);
    });
    const { service } = setup({ inspectBook });
    const bookFile = makeFile("cover-libro.pdf", "v1", { lastModified: 1 });
    const handle = makeDirHandle("Carpeta", [makeFileHandle("cover-libro.pdf", bookFile)]);
    const added = await service.addDirectoryHandle(handle);
    const book = (await service.loadState()).books[0];
    expect(book.totalPages).toBe(12);
    const cover = await service.getCover(book.id);
    expect(cover).toBeInstanceOf(Blob);
    const collection = await service.createCollection("Favoritos");
    await service.toggleFavorite(book.id, true);
    await service.setBookCollections(book.id, [collection.id]);

    const changedFile = makeFile("cover-libro.pdf", "v2-mas-largo", { lastModified: 2 });
    handle.children = [makeFileHandle("cover-libro.pdf", changedFile)];
    fail = true;
    const updated = await service.scanSource(added.source);
    expect(updated).toMatchObject({ added: 0, updated: 1, removed: 0 });

    const after = (await service.loadState()).books[0];
    expect(after).toMatchObject({
      title: book.title,
      author: book.author,
      totalPages: 12,
      favorite: true,
      collectionIds: [collection.id],
      coverUpdatedAt: book.coverUpdatedAt,
    });
    expect(await service.getCover(after.id)).toBeInstanceOf(Blob);

    fail = false;
    const noCoverFile = makeFile("cover-libro.pdf", "v3-sin-portada-imagen", { lastModified: 3 });
    handle.children = [makeFileHandle("cover-libro.pdf", noCoverFile)];
    inspectBook.mockImplementation(() => ({
      title: "Título nuevo",
      author: "Otra autora",
      totalPages: 20,
      coverBlob: null,
    }));
    await service.scanSource(added.source);
    const newer = (await service.loadState()).books[0];
    expect(newer).toMatchObject({ title: "Título nuevo", totalPages: 20, coverUpdatedAt: null });
    expect(await service.getCover(newer.id)).toBe(null);
  });

  it("gestiona errores al abrir libros y eliminar fuentes", async () => {
    const { service, store } = setup();
    const handle = makeDirHandle("Carpeta", [makeFileHandle("uno.pdf", makeFile("uno.pdf"))]);
    const { source } = await service.addDirectoryHandle(handle);
    const [book] = await service.loadState().then((state) => state.books);

    expect(await service.getBookFile(book.id).then((file) => file.name)).toBe("uno.pdf");
    await expect(service.getBookFile("no-existe")).rejects.toMatchObject({ code: "missing" });

    handle.requestPermission = async () => "denied";
    handle.queryPermission = async () => "prompt";
    await expect(service.getBookFile(book.id)).rejects.toMatchObject({ code: "permission" });

    handle.queryPermission = async () => "granted";
    await store.deleteSource(source.id);
    await expect(service.getBookFile(book.id)).rejects.toMatchObject({ code: "source-missing" });

    await store.putSource(source);
    handle.getFileHandle = async () => {
      throw new Error("desapareció");
    };
    await expect(service.getBookFile(book.id)).rejects.toMatchObject({ code: "missing" });

    const removed = await service.removeSource(source.id);
    expect(removed).toEqual({ removedBooks: 1 });
    expect(await store.getBook(book.id)).toBe(null);
    expect(await store.getSource(source.id)).toBe(null);

    await store.putSource({ id: "rara", kind: "otra", name: "Rara" });
    await store.putBook({ id: "raro", sourceId: "rara", fileName: "raro.pdf" });
    await expect(service.getBookFile("raro")).rejects.toMatchObject({ code: "source-missing" });

    await store.putBook({ id: "fantasma", sourceId: "files-borrada", fileName: "x.pdf" });
    await store.putSource({ id: "files-borrada", kind: "files", name: "Archivos" });
    await expect(service.getBookFile("fantasma")).rejects.toMatchObject({ code: "missing" });

    await store.putSource({ id: "files-bien", kind: "files", name: "Archivos" });
    await store.putBook({
      id: "bien",
      sourceId: "files-bien",
      fileName: "bien.pdf",
      format: "pdf",
      lastModified: 0,
    });
    await store.putStoredFile({
      bookId: "bien",
      blob: new Blob(["abc"]),
      type: "",
      lastModified: 0,
    });
    const file = await service.getBookFile("bien");
    expect(file.name).toBe("bien.pdf");
    expect(file.type).toBe("application/pdf");
    expect(file.lastModified).toBe(0);

    const scanned = await service.scanSource({ id: "files-x", kind: "files", name: "Archivos" });
    expect(scanned).toMatchObject({
      added: 0,
      updated: 0,
      removed: 0,
      skipped: 0,
      needsPermission: false,
    });
    await expect(service.removeBook(book.id)).resolves.toBe(true);
  });

  it("tolera errores del inspector y de enumeración de la carpeta", async () => {
    const inspectBook = vi.fn(() => {
      throw new Error("sin inspector");
    });
    const { service } = setup({ inspectBook });
    const imported = await service.importFiles([makeFile("sin-metadatos.pdf")], {
      createSource: true,
      rootName: "Archivos",
    });
    expect(imported.added).toBe(1);
    const [book] = (await service.loadState()).books;
    expect(book).toMatchObject({ title: "sin-metadatos", author: "", totalPages: null });

    const handle = makeDirHandle("Permisos", [], {
      queryPermission: async () => "granted",
      entries() {
        throw new Error("no se puede enumerar");
      },
    });
    const noEnumeration = Object.assign(handle, { entries: undefined, values: undefined });
    await expect(service.addDirectoryHandle(noEnumeration)).rejects.toThrow("enumerar");

    const blockedHandle = makeDirHandle("Bloqueada", []);
    blockedHandle.entries = () => {
      const error = new Error("sin permiso");
      error.name = "NotAllowedError";
      throw error;
    };
    const blocked = await service.scanSource({
      id: "src-bloqueada",
      kind: "directory",
      name: "Bloqueada",
      handle: blockedHandle,
    });
    expect(blocked.needsPermission).toBe(true);
    expect(blocked.source.permission).toBe("prompt");

    const thrower = makeDirHandle("Error", []);
    thrower.entries = () => {
      throw new Error("fallo de disco");
    };
    await expect(
      service.scanSource({ id: "src-error", kind: "directory", name: "Error", handle: thrower }),
    ).rejects.toThrow("fallo de disco");
  });
});
