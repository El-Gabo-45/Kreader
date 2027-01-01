import { describe, it, expect } from "vite-plus/test";
import {
  buildEntrySearchKeys,
  createLookupQuery,
  rankEntryKeys,
  rankEntryMatch,
} from "../../../features/dictionary/dictionaryModel.js";
import {
  collectCompactIndexEntryIndexes,
  createCompactSearchIndex,
  prepareCompactSearchIndex,
  rankCompactEntry,
} from "../../../features/dictionary/dictionarySearchIndex.js";

const ENTRIES = [
  { id: "d:0", term: "canción", reading: "canción" },
  { id: "d:1", term: "canción de cuna", reading: "canción de cuna" },
  { id: "d:2", term: "solo canción", reading: "solo canción" },
  { id: "d:3", term: "perro", reading: "perro" },
  { id: "d:4", term: "perro", reading: "can" },
  { id: "d:5", term: "corazon", reading: "corazón" },
  { id: "d:6", term: "Corazón", reading: "corazón" },
];

function matchedIds(raw, query = createLookupQuery(raw)) {
  const index = prepareCompactSearchIndex(createCompactSearchIndex(ENTRIES));
  return collectCompactIndexEntryIndexes(index, query)
    .map((entryIndex) => ENTRIES[entryIndex])
    .filter((entry) => rankEntryMatch(entry, query) !== null)
    .map((entry) => entry.id)
    .sort();
}

describe("dictionarySearchIndex", () => {
  it("encuentra coincidencias exactas, por prefijo y por subcadena plegando acentos", () => {
    expect(matchedIds("cancion")).toEqual(["d:0", "d:1", "d:2"]);
    expect(matchedIds("cuna")).toEqual(["d:1"]);
    expect(matchedIds("CANCIÓN")).toEqual(["d:0", "d:1", "d:2"]);
    expect(matchedIds("can")).toEqual(["d:0", "d:1", "d:2", "d:4"]);
    expect(matchedIds("inexistente")).toEqual([]);
  });

  it("mantiene las referencias de término y lectura de cada entrada", () => {
    const index = prepareCompactSearchIndex(createCompactSearchIndex(ENTRIES));
    const ids = collectCompactIndexEntryIndexes(index, createLookupQuery("perro"))
      .map((entryIndex) => index.entryIds[entryIndex])
      .sort();
    expect(ids).toEqual(["d:3", "d:4"]);
    expect(matchedIds("can")).toContain("d:4");
  });

  it("reconstruye las claves y la prioridad de cada entrada con las mismas reglas", () => {
    const index = prepareCompactSearchIndex(createCompactSearchIndex(ENTRIES));
    for (const raw of ["can", "cancion", "corazon", "perro", "canción", "inexistente"]) {
      const query = createLookupQuery(raw);
      for (let entryIndex = 0; entryIndex < ENTRIES.length; entryIndex += 1) {
        const expected = rankEntryKeys(buildEntrySearchKeys(ENTRIES[entryIndex]), query);
        expect(rankCompactEntry(index, entryIndex, query)).toBe(expected);
      }
    }
  });

  it("reconstruye el índice tras clonarlo como lo haría IndexedDB", () => {
    const raw = createCompactSearchIndex(ENTRIES);
    const cloned = {
      ...raw,
      keyOffsets: raw.keyOffsets.slice(),
      postingOffsets: raw.postingOffsets.slice(),
      postings: raw.postings.slice(),
    };
    const query = createLookupQuery("cancion");
    const index = prepareCompactSearchIndex(cloned);
    const ids = collectCompactIndexEntryIndexes(index, query)
      .map((entryIndex) => index.entryIds[entryIndex])
      .filter((id) => {
        const entry = ENTRIES.find((item) => item.id === id);
        return rankEntryMatch(entry, query) !== null;
      })
      .sort();
    expect(ids).toEqual(["d:0", "d:1", "d:2"]);
  });
});
