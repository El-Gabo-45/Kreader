import { describe, it, expect, vi } from "vite-plus/test";
import { createDictionaryStore } from "../../../features/dictionary/dictionaryStore.js";

function meta(id, title = id) {
  return { id, title, format: "json", entryCount: 1, kanjiCount: 0, enabled: true };
}

describe("dictionaryStore", () => {
  it("guarda, consulta y elimina metadatos, entradas y kanji en memoria", async () => {
    const store = createDictionaryStore({ indexedDB: null });
    expect(store.isPersistent()).toBe(false);
    expect(await store.getAllDictionaries()).toEqual([]);

    await store.putDictionaryData(
      meta("dict-1"),
      [
        { id: "dict-1:0", dictionaryId: "dict-1", term: "hola", definitions: ["saludo"] },
        { id: "dict-1:1", dictionaryId: "dict-1", term: "perro", definitions: ["animal"] },
      ],
      [{ id: "dict-1:k0", dictionaryId: "dict-1", character: "猫" }],
    );
    await store.putDictionary(meta("dict-2"));
    await store.putDictionary({ ...meta("dict-2"), title: "Actualizado", enabled: false });

    const all = await store.getAllDictionaries();
    expect(all.map((item) => item.id).sort()).toEqual(["dict-1", "dict-2"]);
    const updated = await store.getDictionary("dict-2");
    expect(updated).toMatchObject({ title: "Actualizado", enabled: false });

    const entries = await store.getEntries("dict-1");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ term: "hola", definitions: ["saludo"] });
    expect(await store.getKanji("dict-1")).toEqual([expect.objectContaining({ character: "猫" })]);
    expect(await store.getEntries("dict-2")).toEqual([]);

    await store.deleteDictionary("dict-1");
    expect(await store.getDictionary("dict-1")).toBeNull();
    expect(await store.getEntries("dict-1")).toEqual([]);
    expect(await store.getKanji("dict-1")).toEqual([]);
    expect((await store.getAllDictionaries()).map((item) => item.id)).toEqual(["dict-2"]);

    await store.clear();
    expect(await store.getAllDictionaries()).toEqual([]);
  });

  it("rechaza guardar sin id y degrada a memoria si IndexedDB falla", async () => {
    const fakeIndexedDB = {
      open: vi.fn(() => {
        throw new Error("IndexedDB bloqueado");
      }),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = createDictionaryStore({ indexedDB: fakeIndexedDB });

    await expect(store.putDictionary({ title: "sin id" })).rejects.toThrow(/necesita un id/);
    await store.putDictionary(meta("dict-1"));
    expect(fakeIndexedDB.open).toHaveBeenCalled();
    expect(store.isPersistent()).toBe(false);
    expect(await store.getDictionary("dict-1")).toMatchObject({ id: "dict-1" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
