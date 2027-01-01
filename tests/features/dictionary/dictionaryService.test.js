import { describe, it, expect, vi } from "vite-plus/test";
import { strToU8, zipSync } from "fflate";
import { createDictionaryStore } from "../../../features/dictionary/dictionaryStore.js";
import { createDictionaryService } from "../../../features/dictionary/dictionaryService.js";
import { SEARCH_INDEX_VERSION } from "../../../features/dictionary/dictionarySearchIndex.js";
import { DictionaryError } from "../../../features/dictionary/dictionaryError.js";

function makeYomitanFile(name = "yomitan.zip") {
  const zip = zipSync({
    "index.json": strToU8(
      JSON.stringify({
        title: "Japonés de prueba",
        revision: "1",
        format: 3,
        sourceLanguage: "ja",
        targetLanguage: "es",
      }),
    ),
    "term_bank_1.json": strToU8(
      JSON.stringify([
        [
          "日本語",
          "にほんご",
          "n",
          "n",
          100,
          [{ type: "structured-content", content: { tag: "p", content: "Idioma japonés" } }],
          1,
          "common",
        ],
        ["猫", "ねこ", "", "", 50, ["gato"], 2, ""],
        ["猫", "ねこ", "", "", 50, ["felino"], 3, ""],
      ]),
    ),
    "term_meta_bank_1.json": strToU8(
      JSON.stringify([
        ["猫", "freq", { reading: "ねこ", frequency: 20 }],
        ["猫", "pitch", { reading: "ねこ", pitches: [{ position: 1 }] }],
        ["猫", "ipa", { reading: "ねこ", transcriptions: [{ ipa: "neko" }] }],
      ]),
    ),
    "kanji_bank_1.json": strToU8(
      JSON.stringify([["猫", "ビョウ", "ねこ", ["animal"], ["gato"], { strokes: 11 }]]),
    ),
  });
  return new File([zip], name, { type: "application/zip" });
}

function makeJapaneseFile(name = "japones.zip") {
  const zip = zipSync({
    "index.json": strToU8(
      JSON.stringify({
        title: "Japonés avanzado",
        revision: "1",
        format: 3,
        sourceLanguage: "ja",
        targetLanguage: "es",
      }),
    ),
    "term_bank_1.json": strToU8(
      JSON.stringify([
        ["仕事", "しごと", "n", "n", 100, ["trabajo"], 1, "common"],
        ["休む", "やすむ", "v5", "v5", 80, ["descansar"], 2, "common"],
        ["休み", "やすみ", "n", "n", 70, ["descanso"], 3, "common"],
        ["食べる", "たべる", "v1", "v1", 90, ["comer"], 4, "common"],
      ]),
    ),
  });
  return new File([zip], name, { type: "application/zip" });
}

function makeJsonFile(name = "espanol.json", title = "Español de prueba") {
  const data = {
    title,
    sourceLanguage: "es",
    targetLanguage: "es",
    entries: [
      { term: "canción", reading: "canción", definitions: ["Composición musical"], score: 10 },
      { term: "canción de cuna", definitions: ["Nana para dormir"] },
      { term: "canario", definitions: ["Ave cantora"] },
      { term: "perro", definitions: ["Animal doméstico"] },
      { term: "solo canción", definitions: ["Frase con la palabra"] },
    ],
  };
  return new File([JSON.stringify(data)], name, { type: "application/json" });
}

function setup() {
  const store = createDictionaryStore({ indexedDB: null });
  let clock = 1000;
  let id = 0;
  const service = createDictionaryService({
    store,
    now: () => (clock += 10),
    createId: () => `fixed-${(id += 1)}`,
  });
  return { store, service };
}

describe("dictionaryService", () => {
  it("importa diccionarios Yomitan y JSON, lista metadatos y conserva entradas", async () => {
    const { service, store } = setup();
    const progress = [];
    const imported = await service.importFiles([makeYomitanFile(), makeJsonFile()], {
      onProgress: (event) => progress.push(event),
    });

    expect(imported).toHaveLength(2);
    expect(imported[0]).toMatchObject({
      title: "Japonés de prueba",
      format: "yomitan",
      formatVersion: 3,
      entryCount: 3,
      kanjiCount: 1,
      enabled: true,
    });
    expect(imported[1]).toMatchObject({
      title: "Español de prueba",
      format: "json",
      entryCount: 5,
      enabled: true,
    });
    expect(progress.some((event) => event.phase === "import")).toBe(true);

    const metas = await service.listDictionaries();
    expect(metas.map((meta) => meta.title)).toEqual(["Español de prueba", "Japonés de prueba"]);
    expect(await store.getEntries(imported[0].id)).toHaveLength(3);
    expect(await store.getKanji(imported[0].id)).toHaveLength(1);
  });

  it("rechaza títulos duplicados y archivos sin diccionarios válidos", async () => {
    const { service } = setup();
    await service.importFiles([makeJsonFile("a.json", "Único")]);

    await expect(service.importFiles([makeJsonFile("b.json", "Único")])).rejects.toMatchObject({
      code: "duplicate",
    });
    await expect(service.importFiles([])).rejects.toMatchObject({ code: "empty" });
    await expect(service.importFiles([new File(["{malo"], "malo.json")])).rejects.toBeInstanceOf(
      DictionaryError,
    );
  });

  it("busca por término y lectura con prioridad y devuelve metadatos de Yomitan", async () => {
    const { service } = setup();
    await service.importFiles([makeYomitanFile(), makeJsonFile()]);

    const japanese = await service.lookup("日本語");
    expect(japanese).toMatchObject({
      query: "日本語",
      matchedQuery: "日本語",
      total: 1,
      dictionaryCount: 2,
    });
    expect(japanese.results[0]).toMatchObject({
      kind: "term",
      dictionaryTitle: "Japonés de prueba",
      dictionaryFormat: "yomitan",
      term: "日本語",
      reading: "にほんご",
      definitions: ["Idioma japonés"],
      definitionTags: ["n"],
      rules: ["n"],
      score: 100,
    });

    const byReading = await service.lookup("ねこ");
    expect(byReading.results).toHaveLength(2);
    expect(byReading.results[0]).toMatchObject({
      term: "猫",
      reading: "ねこ",
      definitions: ["gato"],
      frequency: "20",
      pitch: "[1]",
      ipa: "neko",
    });
    expect(byReading.results[1].definitions).toEqual(["felino"]);

    const kanji = await service.lookup("猫");
    expect(kanji.results[0].term).toBe("猫");
    expect(kanji.kanji[0]).toMatchObject({
      kind: "kanji",
      character: "猫",
      onyomi: ["ビョウ"],
      kunyomi: ["ねこ"],
      meanings: ["gato"],
      tags: ["animal"],
    });
  });

  it("ordena coincidencias exactas, sin acentos, por prefijo y por inclusión", async () => {
    const { service } = setup();
    await service.importFiles([makeJsonFile()]);

    const exact = await service.lookup("canción");
    expect(exact.results.map((entry) => entry.term)).toEqual([
      "canción",
      "canción de cuna",
      "solo canción",
    ]);

    const folded = await service.lookup("cancion");
    expect(folded.results[0].term).toBe("canción");

    const prefix = await service.lookup("canci");
    expect(prefix.results[0].term).toBe("canción");

    const contains = await service.lookup("cuna");
    expect(contains.results[0].term).toBe("canción de cuna");
  });

  it("usa tokens de la frase cuando no hay coincidencia completa", async () => {
    const { service } = setup();
    await service.importFiles([makeJsonFile()]);

    const result = await service.lookup("el perro");
    expect(result.query).toBe("el perro");
    expect(result.matchedQuery).toBe("perro");
    expect(result.results[0].term).toBe("perro");

    const empty = await service.lookup("   ");
    expect(empty).toMatchObject({ results: [], kanji: [], total: 0 });
  });

  it("respeta diccionarios desactivados y permite reactivarlos", async () => {
    const { service } = setup();
    const [meta] = await service.importFiles([makeJsonFile()]);

    const disabled = await service.setDictionaryEnabled(meta.id, false);
    expect(disabled.enabled).toBe(false);

    const withoutActive = await service.lookup("perro");
    expect(withoutActive.results).toEqual([]);
    expect(withoutActive.dictionaryCount).toBe(0);

    const includingDisabled = await service.lookup("perro", { includeDisabled: true });
    expect(includingDisabled.results[0].term).toBe("perro");

    await service.setDictionaryEnabled(meta.id, true);
    const active = await service.lookup("perro");
    expect(active.results[0].term).toBe("perro");
  });

  it("elimina diccionarios y limpia su caché de búsqueda", async () => {
    const { service, store } = setup();
    const [meta] = await service.importFiles([makeJsonFile()]);
    expect((await service.lookup("perro")).results).toHaveLength(1);

    expect(await service.removeDictionary(meta.id)).toBe(true);
    expect(await service.removeDictionary(meta.id)).toBe(false);
    expect(await store.getDictionary(meta.id)).toBeNull();
    expect(await service.lookup("perro")).toMatchObject({
      results: [],
      dictionaryCount: 0,
    });
    expect(await service.listDictionaries()).toEqual([]);
    await expect(service.setDictionaryEnabled(meta.id, false)).rejects.toMatchObject({
      code: "missing",
    });
  });

  it("resuelve prefijos japoneses sin espacios con deinflexión de Yomitan", async () => {
    const { service } = setup();
    await service.importFiles([makeJapaneseFile()]);

    const prefix = await service.lookup("仕事が休みでも");
    expect(prefix.matchedQuery).toBe("仕事");
    expect(prefix.matchedLength).toBe(2);
    expect(prefix.results[0]).toMatchObject({
      term: "仕事",
      reading: "しごと",
      definitions: ["trabajo"],
    });

    const deinflected = await service.lookup("食べた");
    expect(deinflected.matchedQuery).toBe("食べた");
    expect(deinflected.matchedLength).toBe(3);
    expect(deinflected.results.map((entry) => entry.term)).toContain("食べる");

    const both = await service.lookup("休みでも");
    expect(both.matchedQuery).toBe("休み");
    expect(both.results.map((entry) => entry.term)).toEqual(
      expect.arrayContaining(["休み", "休む"]),
    );
  });

  it("precarga los datos para que la primera consulta use el índice en memoria", async () => {
    const entries = [
      {
        id: "d1:0",
        dictionaryId: "d1",
        term: "casa",
        reading: "casa",
        definitions: ["hogar"],
        rules: [],
        tags: [],
        definitionTags: [],
        score: 0,
        sequence: 0,
        sourceIndex: 0,
      },
      {
        id: "d1:1",
        dictionaryId: "d1",
        term: "casado",
        reading: "casado",
        definitions: ["unido"],
        rules: [],
        tags: [],
        definitionTags: [],
        score: 0,
        sequence: 1,
        sourceIndex: 1,
      },
    ];
    const meta = {
      id: "d1",
      title: "Español",
      format: "json",
      sourceLanguage: "es",
      enabled: true,
      importedAt: 1,
      entryCount: entries.length,
    };
    const store = {
      getAllDictionaries: vi.fn(async () => [meta]),
      getEntries: vi.fn(async () => entries),
      getKanji: vi.fn(async () => []),
    };
    const service = createDictionaryService({ store });

    await service.prewarm();
    expect(store.getEntries).toHaveBeenCalledTimes(1);
    const first = await service.lookup("casa");
    expect(first.results.map((entry) => entry.term)).toEqual(["casa", "casado"]);
    expect(store.getEntries).toHaveBeenCalledTimes(1);

    const second = await service.lookup("casado");
    expect(second.results[0].term).toBe("casado");
    expect(store.getEntries).toHaveBeenCalledTimes(1);
  });

  it("distingue mayúsculas y acentos al consultar el índice indexado", async () => {
    const { service } = setup();
    const data = {
      title: "Índice",
      sourceLanguage: "es",
      entries: [
        { term: "cancion", definitions: ["sin tilde"], score: 5 },
        { term: "Canción", definitions: ["con tilde"] },
        { term: "canción de cuna", definitions: ["frase"] },
        { term: "solo canción", definitions: ["inclusión"] },
      ],
    };
    await service.importFiles([
      new File([JSON.stringify(data)], "indice.json", { type: "application/json" }),
    ]);

    expect((await service.lookup("cancion")).results.map((entry) => entry.term)).toEqual([
      "cancion",
      "Canción",
      "canción de cuna",
      "solo canción",
    ]);
    expect((await service.lookup("CANCIÓN")).results.map((entry) => entry.term)).toEqual([
      "Canción",
      "cancion",
      "canción de cuna",
      "solo canción",
    ]);
    expect((await service.lookup("cuna")).results[0].term).toBe("canción de cuna");
  });

  it("consulta diccionarios antiguos sin cargar todas las entradas en memoria", async () => {
    const store = createDictionaryStore({ indexedDB: null });
    const meta = {
      id: "legacy-1",
      title: "Legado",
      format: "json",
      sourceLanguage: "es",
      enabled: true,
      importedAt: 1,
      entryCount: 4,
    };
    await store.putDictionary(meta);
    await store.putDictionaryData(meta, [
      {
        id: "legacy-1:0",
        dictionaryId: "legacy-1",
        term: "canción",
        reading: "canción",
        definitions: ["Composición musical"],
      },
      {
        id: "legacy-1:1",
        dictionaryId: "legacy-1",
        term: "canción de cuna",
        reading: "canción de cuna",
        definitions: ["Nana"],
      },
      {
        id: "legacy-1:2",
        dictionaryId: "legacy-1",
        term: "perro",
        reading: "perro",
        definitions: ["Animal"],
      },
      {
        id: "legacy-1:3",
        dictionaryId: "legacy-1",
        term: "solo canción",
        reading: "solo canción",
        definitions: ["Frase"],
      },
    ]);
    const getEntries = vi.spyOn(store, "getEntries");
    const service = createDictionaryService({ store });

    const result = await service.lookup("cancion");
    expect(result.results.map((entry) => entry.term)).toEqual([
      "canción",
      "canción de cuna",
      "solo canción",
    ]);
    expect((await service.lookup("cuna")).results[0].term).toBe("canción de cuna");
    expect(getEntries).not.toHaveBeenCalled();

    await service.prewarm();
    expect((await store.getDictionary("legacy-1")).searchIndexVersion).toBe(
      SEARCH_INDEX_VERSION,
    );
    expect(getEntries).toHaveBeenCalledTimes(1);
    const compactIndex = await store.getSearchIndex("legacy-1");
    expect(compactIndex?.entryIds).toHaveLength(4);
    const migrated = await store.getEntries("legacy-1");
    expect(migrated.every((entry) => !("foldTerm" in entry))).toBe(true);

    getEntries.mockClear();
    expect((await service.lookup("cancion")).results.map((entry) => entry.term)).toEqual([
      "canción",
      "canción de cuna",
      "solo canción",
    ]);
    expect(getEntries).not.toHaveBeenCalled();
  });

  it("no bloquea la primera consulta cargando diccionarios aunque la precarga no haya terminado", async () => {
    const store = createDictionaryStore({ indexedDB: null });
    const meta = {
      id: "legacy-2",
      title: "Legado japonés",
      format: "yomitan",
      sourceLanguage: "ja",
      enabled: true,
      importedAt: 1,
      entryCount: 1,
    };
    await store.putDictionary(meta);
    await store.putDictionaryData(
      meta,
      [
        {
          id: "legacy-2:0",
          dictionaryId: "legacy-2",
          term: "猫",
          reading: "ねこ",
          definitions: ["gato"],
          tags: [],
          definitionTags: [],
          rules: [],
          score: 0,
          sequence: 0,
          sourceIndex: 0,
        },
      ],
      [],
    );
    const getEntries = vi.spyOn(store, "getEntries");
    const service = createDictionaryService({ store });
    const result = await service.lookup("猫");
    expect(result.results[0]).toMatchObject({ term: "猫", reading: "ねこ" });
    expect(getEntries).not.toHaveBeenCalled();
  });

  it("limita el número de resultados y notifica errores al importar", async () => {
    const { service } = setup();
    await service.importFiles([makeJsonFile()]);
    const result = await service.lookup("canción", { limit: 1 });
    expect(result.results).toHaveLength(1);
    expect(result.total).toBe(3);

    const error = new Error("boom");
    const failingStore = {
      getAllDictionaries: vi.fn(async () => {
        throw error;
      }),
    };
    const failingService = createDictionaryService({ store: failingStore });
    await expect(failingService.listDictionaries()).rejects.toThrow("boom");
  });
});
