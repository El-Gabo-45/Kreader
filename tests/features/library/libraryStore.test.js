import { describe, it, expect } from "vite-plus/test";
import { createLibraryStore } from "../../../features/library/libraryStore.js";

describe("libraryStore (almacén en memoria sin IndexedDB)", () => {
  it("guarda, lee y elimina libros, portadas, fuentes, colecciones y archivos", async () => {
    const store = createLibraryStore({ indexedDB: null });
    expect(store.isPersistent()).toBe(false);

    const book = {
      id: "b1",
      title: "Uno",
      favorite: false,
      collectionIds: ["c1"],
      meta: { pages: 2 },
    };
    await store.putBook(book);
    book.title = "Mutado fuera";
    expect((await store.getBook("b1")).title).toBe("Uno");

    await store.putBook({ ...book, title: "Dos" });
    expect((await store.getAllBooks()).map((item) => item.title)).toEqual(["Dos"]);

    const cover = new Blob(["cover"], { type: "image/jpeg" });
    await store.putCover("b1", cover);
    expect(await store.getCover("b1")).toBe(cover);
    await store.deleteCover("b1");
    expect(await store.getCover("b1")).toBe(null);

    await store.putSource({ id: "s1", name: "Carpeta", kind: "directory" });
    expect((await store.getSource("s1")).name).toBe("Carpeta");
    expect(await store.getAllSources()).toHaveLength(1);
    await store.deleteSource("s1");
    expect(await store.getAllSources()).toEqual([]);

    await store.putCollection({ id: "c1", name: "Favoritos" });
    expect((await store.getCollection("c1")).name).toBe("Favoritos");
    expect(await store.getAllCollections()).toHaveLength(1);
    await store.deleteCollection("c1");
    expect(await store.getAllCollections()).toEqual([]);

    const fileBlob = new Blob(["pdf"], { type: "application/pdf" });
    await store.putStoredFile({ bookId: "b1", blob: fileBlob, name: "uno.pdf" });
    expect((await store.getStoredFile("b1")).name).toBe("uno.pdf");
    await store.deleteStoredFile("b1");
    expect(await store.getStoredFile("b1")).toBe(null);

    await store.deleteBook("b1");
    expect(await store.getBook("b1")).toBe(null);

    await store.putBook({ id: "b2" });
    await store.clear();
    expect(await store.getAllBooks()).toEqual([]);
  });

  it("valida identificadores obligatorios y cierra sin errores", async () => {
    const store = createLibraryStore({ indexedDB: null });
    await expect(store.putBook({})).rejects.toThrow("id");
    await expect(store.putSource({})).rejects.toThrow("fuente");
    await expect(store.putCollection({})).rejects.toThrow("colección");
    await expect(store.putStoredFile({})).rejects.toThrow("bookId");
    expect(() => store.close()).not.toThrow();
  });
});
