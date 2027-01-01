/**
 * Servicio de diccionarios: importación, activación/eliminación y búsqueda
 * de definiciones y kanji. Mantiene una caché en memoria de las entradas
 * cargadas desde el almacén para acelerar las consultas.
 */

import { t } from "../../shared/i18n/index.js";
import { createDictionaryStore } from "./dictionaryStore.js";
import {
  createDictionaryId,
  createLookupQuery,
  getFileExtension,
  sortDictionaryMetas,
  buildEntrySearchKeys,
  rankEntryKeys,
} from "./dictionaryModel.js";
import { parseDictionaryFile, parseStarDictGroup } from "./dictionaryParser.js";
import { DictionaryError } from "./dictionaryError.js";
import {
  collectCompactIndexEntryIndexes,
  createCompactSearchIndex,
  prepareCompactSearchIndex,
  rankCompactEntry,
  SEARCH_INDEX_VERSION,
} from "./dictionarySearchIndex.js";
import {
  inferLanguageFromText,
  isCjkLanguage,
  normalizeLanguageCode,
} from "./dictionaryLanguage.js";

const STARDICT_EXTENSIONS = new Set(["ifo", "idx", "dict", "dict.dz"]);
let sharedYomitanEngine = null;
let sharedYomitanEnginePromise = null;

async function getYomitanEngine() {
  if (sharedYomitanEngine) return sharedYomitanEngine;
  if (!sharedYomitanEnginePromise) {
    sharedYomitanEnginePromise = import("./yomitan/lookup.js")
      .then(({ createYomitanLookupEngine }) => {
        if (!sharedYomitanEngine) sharedYomitanEngine = createYomitanLookupEngine();
        return sharedYomitanEngine;
      })
      .catch((error) => {
        sharedYomitanEnginePromise = null;
        throw error;
      });
  }
  return sharedYomitanEnginePromise;
}

function addTermIndexEntry(map, key, entry) {
  if (!key) return;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, entry);
  } else if (Array.isArray(existing)) {
    existing.push(entry);
  } else {
    map.set(key, [existing, entry]);
  }
}

function buildEntriesByTerm(entries) {
  const map = new Map();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    addTermIndexEntry(map, entry.term, entry);
    if (entry.reading && entry.reading !== entry.term) {
      addTermIndexEntry(map, entry.reading, entry);
    }
  }
  return map;
}

function nowMs() {
  return globalThis.performance?.now?.() ?? Date.now();
}

function yieldToMain() {
  if (typeof globalThis.scheduler?.yield === "function") return globalThis.scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function buildEntriesByTermAsync(entries) {
  const map = new Map();
  let sliceStart = nowMs();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    addTermIndexEntry(map, entry.term, entry);
    if (entry.reading && entry.reading !== entry.term) {
      addTermIndexEntry(map, entry.reading, entry);
    }
    if ((index & 2047) === 0 && nowMs() - sliceStart >= 6) {
      await yieldToMain();
      sliceStart = nowMs();
    }
  }
  return map;
}

function addIndexRecord(map, key, recordIndex) {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, recordIndex);
  } else if (Array.isArray(existing)) {
    existing.push(recordIndex);
  } else {
    map.set(key, [existing, recordIndex]);
  }
}

function finishLegacyIndex(entries, keys, byFolded) {
  return ensureLegacyPrefixIndex({
    keys,
    byFolded,
    sortedKeys: null,
    joinedKeys: null,
    keyOffsets: null,
    seen: new Uint32Array(entries.length),
    seenEpoch: 0,
  });
}

function buildLegacyIndex(entries) {
  const keys = [];
  const byFolded = new Map();
  for (let index = 0; index < entries.length; index += 1) {
    const record = buildEntrySearchKeys(entries[index]);
    keys[index] = record;
    addIndexRecord(byFolded, record.foldTerm, index);
    if (record.foldReading && record.foldReading !== record.foldTerm) {
      addIndexRecord(byFolded, record.foldReading, index);
    }
  }
  return finishLegacyIndex(entries, keys, byFolded);
}

async function buildLegacyIndexAsync(entries) {
  const keys = [];
  const byFolded = new Map();
  let sliceStart = nowMs();
  for (let index = 0; index < entries.length; index += 1) {
    const record = buildEntrySearchKeys(entries[index]);
    keys[index] = record;
    addIndexRecord(byFolded, record.foldTerm, index);
    if (record.foldReading && record.foldReading !== record.foldTerm) {
      addIndexRecord(byFolded, record.foldReading, index);
    }
    if ((index & 2047) === 0 && nowMs() - sliceStart >= 6) {
      await yieldToMain();
      sliceStart = nowMs();
    }
  }
  await yieldToMain();
  return finishLegacyIndex(entries, keys, byFolded);
}

function ensureLegacyPrefixIndex(index) {
  if (index.sortedKeys) return index;
  const sortedKeys = Array.from(index.byFolded.keys()).sort();
  const keyOffsets = new Uint32Array(sortedKeys.length);
  let offset = 0;
  for (let i = 0; i < sortedKeys.length; i += 1) {
    keyOffsets[i] = offset;
    offset += sortedKeys[i].length + 1;
  }
  index.sortedKeys = sortedKeys;
  index.joinedKeys = sortedKeys.join("\n");
  index.keyOffsets = keyOffsets;
  return index;
}

function findKeyIndexAtOffset(offsets, position) {
  let low = 0;
  let high = offsets.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (offsets[middle] <= position) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function collectLegacyIndexMatches(index, queryObj, emit) {
  if (!index || !queryObj?.folded) return;
  if (index.seenEpoch >= 0xffffffff) {
    index.seen.fill(0);
    index.seenEpoch = 0;
  }
  index.seenEpoch += 1;
  const epoch = index.seenEpoch;
  const { keys, byFolded, seen } = index;

  const consider = (recordIndex) => {
    if (seen[recordIndex] === epoch) return;
    seen[recordIndex] = epoch;
    const rank = rankEntryKeys(keys[recordIndex], queryObj);
    if (rank !== null) emit(rank, recordIndex);
  };

  const visitBucket = (key) => {
    const bucket = byFolded.get(key);
    if (bucket === undefined) return;
    if (Array.isArray(bucket)) {
      for (let i = 0; i < bucket.length; i += 1) consider(bucket[i]);
    } else {
      consider(bucket);
    }
  };

  const folded = queryObj.folded;
  visitBucket(folded);

  ensureLegacyPrefixIndex(index);
  const { sortedKeys, joinedKeys, keyOffsets } = index;

  let low = 0;
  let high = sortedKeys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedKeys[middle] < folded) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < sortedKeys.length && sortedKeys[i].startsWith(folded); i += 1) {
    visitBucket(sortedKeys[i]);
  }

  let position = joinedKeys.indexOf(folded);
  let lastKeyIndex = -1;
  while (position !== -1) {
    const keyIndex = findKeyIndexAtOffset(keyOffsets, position);
    if (keyIndex !== lastKeyIndex) {
      visitBucket(sortedKeys[keyIndex]);
      lastKeyIndex = keyIndex;
    }
    position = joinedKeys.indexOf(folded, position + 1);
  }
}

function shouldBuildLegacyIndex(meta) {
  return !isCjkLanguage(normalizeLanguageCode(meta?.sourceLanguage));
}

function hasFastLookupStore(store) {
  return Boolean(
    typeof store?.getEntriesByExactTerms === "function" &&
      typeof store?.getEntriesByFoldedPrefix === "function" &&
      typeof store?.getEntriesByFoldedContains === "function" &&
      typeof store?.getKanjiByCharacters === "function",
  );
}

function supportsLegacyScan(store) {
  return typeof store?.getEntriesByLegacyQuery === "function";
}

function supportsIndexRebuild(store) {
  return typeof store?.rebuildSearchIndex === "function";
}

function supportsCompactSearchIndex(store) {
  return Boolean(
    typeof store?.getSearchIndex === "function" &&
      typeof store?.putSearchIndex === "function" &&
      typeof store?.getEntriesByIds === "function",
  );
}

function supportsFastLegacy(meta) {
  return Number(meta?.searchIndexVersion) >= 2;
}

function supportsCompactLegacy(meta) {
  return Number(meta?.searchIndexVersion) >= SEARCH_INDEX_VERSION;
}

function createDictionaryData(meta, entries, kanji) {
  return {
    entries,
    entriesByTerm: buildEntriesByTerm(entries),
    legacy: shouldBuildLegacyIndex(meta) ? buildLegacyIndex(entries) : null,
    kanji,
  };
}

async function createDictionaryDataAsync(meta, entries, kanji) {
  const entriesByTerm = await buildEntriesByTermAsync(entries);
  let legacy = null;
  if (shouldBuildLegacyIndex(meta)) {
    await yieldToMain();
    legacy = await buildLegacyIndexAsync(entries);
  }
  return { entries, entriesByTerm, legacy, kanji };
}

function getLegacyIndex(data) {
  if (!data) return null;
  if (!data.legacy) data.legacy = buildLegacyIndex(data.entries);
  return data.legacy;
}

function getTextPrefixByCodePoints(text, length) {
  const count = Math.max(0, Number(length) || 0);
  if (count <= 0) return "";
  return Array.from(String(text || ""))
    .slice(0, count)
    .join("");
}

function getChainLength(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return 0;
  let length = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const candidateLength = Array.isArray(candidate) ? candidate.length : 0;
    if (candidateLength < length) length = candidateLength;
  }
  return Number.isFinite(length) ? length : 0;
}

function getInflectionChainLength(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return 0;
  let length = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const rules = Array.isArray(candidate?.inflectionRules) ? candidate.inflectionRules : [];
    if (rules.length < length) length = rules.length;
  }
  return Number.isFinite(length) ? length : 0;
}

function isBetterYomitanCandidate(candidate, existing) {
  if (!existing) return true;
  if (candidate.maxOriginalTextLength !== existing.maxOriginalTextLength) {
    return candidate.maxOriginalTextLength > existing.maxOriginalTextLength;
  }
  const candidateTextChain = getChainLength(candidate.textProcessorRuleChainCandidates);
  const existingTextChain = getChainLength(existing.textProcessorRuleChainCandidates);
  if (candidateTextChain !== existingTextChain) return candidateTextChain < existingTextChain;
  const candidateInflection = getInflectionChainLength(candidate.inflectionRuleChainCandidates);
  const existingInflection = getInflectionChainLength(existing.inflectionRuleChainCandidates);
  if (candidateInflection !== existingInflection) {
    return candidateInflection < existingInflection;
  }
  if (candidate.sourceTermExactMatchCount !== existing.sourceTermExactMatchCount) {
    return candidate.sourceTermExactMatchCount > existing.sourceTermExactMatchCount;
  }
  return false;
}

function resolveLanguageForMeta(meta, text, languageHint) {
  const metaLanguage = normalizeLanguageCode(meta?.sourceLanguage);
  if (metaLanguage) return metaLanguage;
  return inferLanguageFromText(text, languageHint);
}

function shouldUseLegacyForMeta(meta, text, languageHint) {
  return !isCjkLanguage(resolveLanguageForMeta(meta, text, languageHint));
}

function getStarDictBaseKey(fileName) {
  const normalized = String(fileName || "")
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "");
  const lower = normalized.toLowerCase();
  if (lower.endsWith(".dict.dz")) return normalized.slice(0, -".dict.dz".length);
  const dot = normalized.lastIndexOf(".");
  return dot > 0 ? normalized.slice(0, dot) : normalized;
}

function groupInputFiles(files) {
  const stardictGroups = new Map();
  const otherFiles = [];
  for (const file of files) {
    const extension = getFileExtension(file?.name || "");
    if (STARDICT_EXTENSIONS.has(extension)) {
      const key = getStarDictBaseKey(file?.name || "");
      if (!stardictGroups.has(key)) stardictGroups.set(key, []);
      stardictGroups.get(key).push(file);
    } else {
      otherFiles.push(file);
    }
  }
  return { stardictGroups, otherFiles };
}

function normalizeParsedDictionary(parsed) {
  if (!parsed || !Array.isArray(parsed.entries) || parsed.entries.length === 0) {
    throw new DictionaryError(t("dictionary.noValidEntries"), "invalid");
  }
  return {
    title: parsed.title || t("dictionary.defaultTitle"),
    format: parsed.format || "json",
    revision: String(parsed.revision || "1"),
    sourceLanguage: String(parsed.sourceLanguage || ""),
    targetLanguage: String(parsed.targetLanguage || ""),
    author: String(parsed.author || ""),
    description: String(parsed.description || ""),
    sourceName: String(parsed.sourceName || ""),
    entries: parsed.entries,
    kanji: Array.isArray(parsed.kanji) ? parsed.kanji : [],
    tagMeta: parsed.tagMeta && typeof parsed.tagMeta === "object" ? parsed.tagMeta : {},
    formatVersion: parsed.formatVersion ?? null,
  };
}

function buildStoredEntries(id, entries) {
  const stored = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry?.term || !Array.isArray(entry.definitions) || entry.definitions.length === 0) {
      continue;
    }
    const searchKeys = buildEntrySearchKeys(entry);
    const storedEntry = {
      id: `${id}:${stored.length}`,
      dictionaryId: id,
      term: String(entry.term),
      reading: String(entry.reading || entry.term),
      definitions: entry.definitions.map(String),
      tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [],
      definitionTags: Array.isArray(entry.definitionTags) ? entry.definitionTags.map(String) : [],
      rules: Array.isArray(entry.rules) ? entry.rules.map(String) : [],
      score: Number.isFinite(Number(entry.score)) ? Number(entry.score) : 0,
      sequence: Number.isFinite(Number(entry.sequence)) ? Number(entry.sequence) : 0,
      frequency: String(entry.frequency || ""),
      pitch: String(entry.pitch || ""),
      ipa: String(entry.ipa || ""),
      sourceIndex: index,
      foldTerm: searchKeys.foldTerm,
    };
    if (searchKeys.foldReading && searchKeys.foldReading !== searchKeys.foldTerm) {
      storedEntry.foldReading = searchKeys.foldReading;
    }
    stored.push(storedEntry);
  }
  return stored;
}

function buildStoredKanji(id, kanji) {
  const stored = [];
  for (const item of kanji) {
    if (!item?.character) continue;
    stored.push({
      id: `${id}:k${stored.length}`,
      dictionaryId: id,
      character: String(item.character),
      onyomi: Array.isArray(item.onyomi) ? item.onyomi.map(String) : [],
      kunyomi: Array.isArray(item.kunyomi) ? item.kunyomi.map(String) : [],
      tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
      meanings: Array.isArray(item.meanings) ? item.meanings.map(String) : [],
      stats: item.stats && typeof item.stats === "object" ? item.stats : {},
      frequency: String(item.frequency || ""),
    });
  }
  return stored;
}

function normalizeResultMeta(meta) {
  return {
    id: meta.id,
    title: meta.title,
    format: meta.format,
    sourceLanguage: meta.sourceLanguage || "",
    targetLanguage: meta.targetLanguage || "",
    tagMeta: meta.tagMeta || {},
  };
}

function toEntryResult(match, meta) {
  const { entry, rank } = match;
  return {
    kind: "term",
    id: entry.id,
    dictionaryId: meta.id,
    dictionaryTitle: meta.title,
    dictionaryFormat: meta.format,
    term: entry.term,
    reading: entry.reading && entry.reading !== entry.term ? entry.reading : "",
    definitions: entry.definitions,
    tags: entry.tags || [],
    definitionTags: entry.definitionTags || [],
    rules: entry.rules || [],
    score: entry.score,
    frequency: entry.frequency || "",
    pitch: entry.pitch || "",
    ipa: entry.ipa || "",
    rank,
    tagMeta: meta.tagMeta || {},
  };
}

function toKanjiResult(entry, meta) {
  return {
    kind: "kanji",
    id: entry.id,
    dictionaryId: meta.id,
    dictionaryTitle: meta.title,
    dictionaryFormat: meta.format,
    character: entry.character,
    onyomi: entry.onyomi || [],
    kunyomi: entry.kunyomi || [],
    meanings: entry.meanings || [],
    tags: entry.tags || [],
    stats: entry.stats || {},
    frequency: entry.frequency || "",
    tagMeta: meta.tagMeta || {},
  };
}

export function createDictionaryService({
  store = createDictionaryStore(),
  now = () => Date.now(),
  createId = createDictionaryId,
} = {}) {
  if (!store) throw new Error(t("dictionary.storeRequired"));
  const dataCache = new Map();
  const loadingData = new Map();
  const compactIndexCache = new Map();
  const loadingCompactIndex = new Map();
  let metasCache = null;
  const resultCache = new Map();
  const migratingById = new Map();
  const MAX_RESULT_CACHE_SIZE = 32;

  function clearResultCache() {
    resultCache.clear();
  }

  async function getMetas() {
    if (!metasCache) metasCache = await store.getAllDictionaries();
    return metasCache;
  }

  function rememberResult(key, result) {
    if (resultCache.has(key)) resultCache.delete(key);
    resultCache.set(key, result);
    while (resultCache.size > MAX_RESULT_CACHE_SIZE) {
      const firstKey = resultCache.keys().next().value;
      if (firstKey === undefined) break;
      resultCache.delete(firstKey);
    }
  }

  async function listDictionaries() {
    return sortDictionaryMetas(await getMetas());
  }

  async function existingTitles() {
    const metas = await getMetas();
    return new Set(metas.map((meta) => String(meta.title || "").toLocaleLowerCase("es")));
  }

  async function generateUniqueId() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const id = `dict-${createId()}`.replace(/^dict-dict-/, "dict-");
      if (!(await store.getDictionary(id))) return id;
    }
    return `dict-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async function importFiles(files, { onProgress = null } = {}) {
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0) {
      throw new DictionaryError(t("dictionary.selectFiles"), "empty");
    }
    onProgress?.({ phase: "parse", index: 0, total: list.length });
    const parsedList = [];
    try {
      const { stardictGroups, otherFiles } = groupInputFiles(list);
      for (const group of stardictGroups.values()) {
        const sourceName = group.map((file) => file.name).join(", ");
        const parsed = await parseStarDictGroup(group, { sourceName });
        parsedList.push(normalizeParsedDictionary(parsed));
      }
      for (const file of otherFiles) {
        const parsed = await parseDictionaryFile(file, { sourceName: file.name });
        parsedList.push(normalizeParsedDictionary(parsed));
      }
    } catch (error) {
      if (error instanceof DictionaryError) throw error;
      throw new DictionaryError(
        t("dictionary.readFailedDetail", {
          detail: error?.message || t("dictionary.unrecognizedFormat"),
        }),
        "invalid",
      );
    }

    if (parsedList.length === 0) {
      throw new DictionaryError(t("dictionary.noValidDictionaries"), "invalid");
    }

    const titles = await existingTitles();
    const seenTitles = new Set();
    for (const parsed of parsedList) {
      const key = parsed.title.toLocaleLowerCase("es");
      if (titles.has(key) || seenTitles.has(key)) {
        throw new DictionaryError(
          t("dictionary.duplicateTitle", { title: parsed.title }),
          "duplicate",
        );
      }
      seenTitles.add(key);
    }

    const imported = [];
    for (let index = 0; index < parsedList.length; index += 1) {
      const parsed = parsedList[index];
      const id = await generateUniqueId();
      const entries = buildStoredEntries(id, parsed.entries);
      const kanji = buildStoredKanji(id, parsed.kanji);
      if (entries.length === 0) {
        throw new DictionaryError(
          t("dictionary.noUsableEntries", { title: parsed.title }),
          "invalid",
        );
      }
      const compactSearchIndex = supportsCompactSearchIndex(store)
        ? createCompactSearchIndex(entries)
        : null;
      const meta = {
        id,
        title: parsed.title,
        format: parsed.format,
        formatVersion: parsed.formatVersion,
        revision: parsed.revision,
        sourceLanguage: parsed.sourceLanguage,
        targetLanguage: parsed.targetLanguage,
        author: parsed.author,
        description: parsed.description,
        sourceName: parsed.sourceName,
        entryCount: entries.length,
        kanjiCount: kanji.length,
        enabled: true,
        importedAt: now() + index,
        tagMeta: parsed.tagMeta,
        searchIndexVersion: compactSearchIndex ? SEARCH_INDEX_VERSION : 2,
      };
      await store.putDictionaryData(meta, entries, kanji, compactSearchIndex);
      compactIndexCache.delete(id);
      if (hasFastLookupStore(store)) {
        dataCache.delete(id);
      } else {
        dataCache.set(id, createDictionaryData(meta, entries, kanji));
      }
      metasCache = null;
      clearResultCache();
      imported.push(meta);
      onProgress?.({
        phase: "import",
        index: index + 1,
        total: parsedList.length,
        title: parsed.title,
      });
    }
    return imported;
  }

  async function removeDictionary(id) {
    if (!id) return false;
    const existing = await store.getDictionary(id);
    if (!existing) return false;
    await store.deleteDictionary(id);
    dataCache.delete(id);
    loadingData.delete(id);
    compactIndexCache.delete(id);
    loadingCompactIndex.delete(id);
    metasCache = null;
    clearResultCache();
    return true;
  }

  async function setDictionaryEnabled(id, enabled) {
    const meta = await store.getDictionary(id);
    if (!meta) {
      throw new DictionaryError(t("dictionary.notInstalled"), "missing");
    }
    const updated = { ...meta, enabled: Boolean(enabled) };
    await store.putDictionary(updated);
    metasCache = null;
    clearResultCache();
    return updated;
  }

  function getDictionaryData(meta, { chunked = false } = {}) {
    const cached = dataCache.get(meta.id);
    if (cached) return Promise.resolve(cached);
    const pending = loadingData.get(meta.id);
    if (pending) return pending;
    const promise = (async () => {
      const [entries, kanji] = await Promise.all([
        store.getEntries(meta.id),
        store.getKanji(meta.id),
      ]);
      const data = chunked
        ? await createDictionaryDataAsync(meta, entries, kanji)
        : createDictionaryData(meta, entries, kanji);
      dataCache.set(meta.id, data);
      return data;
    })();
    loadingData.set(meta.id, promise);
    const clear = () => {
      if (loadingData.get(meta.id) === promise) loadingData.delete(meta.id);
    };
    promise.then(clear, clear);
    return promise;
  }

  async function loadCompactIndex(meta) {
    const cached = compactIndexCache.get(meta.id);
    if (cached) return cached;
    const pending = loadingCompactIndex.get(meta.id);
    if (pending) return pending;
    const promise = (async () => {
      let raw = await store.getSearchIndex(meta.id);
      let prepared = prepareCompactSearchIndex(raw);
      if (!prepared) {
        const entries = await store.getEntries(meta.id);
        raw = createCompactSearchIndex(entries);
        await store.putSearchIndex(meta.id, raw);
        prepared = prepareCompactSearchIndex(raw);
      }
      if (prepared) compactIndexCache.set(meta.id, prepared);
      return prepared;
    })();
    loadingCompactIndex.set(meta.id, promise);
    const clear = () => {
      if (loadingCompactIndex.get(meta.id) === promise) loadingCompactIndex.delete(meta.id);
    };
    promise.then(clear, clear);
    return promise;
  }

  function migrateDictionary(meta) {
    if (!meta?.id) return Promise.resolve(meta);
    const compact = supportsCompactSearchIndex(store);
    if (compact) {
      if (supportsCompactLegacy(meta)) return Promise.resolve(meta);
    } else {
      if (supportsFastLegacy(meta)) return Promise.resolve(meta);
      if (!hasFastLookupStore(store) || !supportsIndexRebuild(store)) {
        return Promise.resolve(meta);
      }
    }
    const pending = migratingById.get(meta.id);
    if (pending) return pending;
    const promise = (async () => {
      if (compact) {
        // Los diccionarios antiguos no necesitan reescribir todas sus
        // entradas: basta con construir un índice compacto de claves.
        const entries = await store.getEntries(meta.id);
        const raw = createCompactSearchIndex(entries);
        await store.putSearchIndex(meta.id, raw);
        compactIndexCache.set(meta.id, prepareCompactSearchIndex(raw));
        const updated = { ...meta, searchIndexVersion: SEARCH_INDEX_VERSION };
        await store.putDictionary(updated);
        dataCache.delete(meta.id);
        metasCache = null;
        clearResultCache();
        return updated;
      }
      await store.rebuildSearchIndex(meta.id);
      const updated = { ...meta, searchIndexVersion: 2 };
      await store.putDictionary(updated);
      dataCache.delete(meta.id);
      metasCache = null;
      clearResultCache();
      return updated;
    })();
    migratingById.set(meta.id, promise);
    const clear = () => {
      if (migratingById.get(meta.id) === promise) migratingById.delete(meta.id);
    };
    promise.then(clear, clear);
    return promise;
  }

  async function prewarm() {
    const metas = await getMetas();
    const activeMetas = metas.filter((meta) => meta.enabled !== false);
    if (activeMetas.length === 0) return;
    const compact = supportsCompactSearchIndex(store);
    const canMigrate =
      compact || (hasFastLookupStore(store) && supportsIndexRebuild(store));
    if (canMigrate) {
      // Migra en segundo plano los diccionarios antiguos: así la primera
      // consulta no recorre todas las entradas ni bloquea la interfaz.
      for (const meta of activeMetas) {
        if (compact ? supportsCompactLegacy(meta) : supportsFastLegacy(meta)) continue;
        const language = resolveLanguageForMeta(meta, "", "");
        if (isCjkLanguage(language)) continue;
        try {
          await migrateDictionary(meta);
        } catch {
          // Un diccionario dañado no debe cancelar la precarga de los demás.
        }
        await yieldToMain();
      }
    }
    // El motor de Yomitan incluye todos los transformadores: se carga en
    // segundo plano solo cuando hay diccionarios que consultar.
    const engine = await getYomitanEngine();
    const languageSamples = { ja: "あ", zh: "我", yue: "我", ko: "가" };
    const languages = new Set();
    for (const meta of activeMetas) {
      const language = resolveLanguageForMeta(meta, "", "");
      if (language) languages.add(language);
    }
    for (const language of languages) {
      try {
        engine.findTerms(languageSamples[language] || "a", {
          language,
          entriesByTerm: new Map(),
        });
      } catch {
        // Un idioma sin transformador no debe impedir la precarga.
      }
      await yieldToMain();
    }
    if (hasFastLookupStore(store)) return;
    for (const meta of activeMetas) {
      try {
        await getDictionaryData(meta, { chunked: true });
      } catch {
        // Un diccionario dañado no debe cancelar la precarga de los demás.
      }
      await yieldToMain();
    }
  }

  function compareYomitanMatches(a, b) {
    const aInfo = a.yomitan;
    const bInfo = b.yomitan;
    if (aInfo.maxOriginalTextLength !== bInfo.maxOriginalTextLength) {
      return bInfo.maxOriginalTextLength - aInfo.maxOriginalTextLength;
    }
    const textChainDiff = aInfo.textChainLength - bInfo.textChainLength;
    if (textChainDiff) return textChainDiff;
    const inflectionDiff = aInfo.inflectionChainLength - bInfo.inflectionChainLength;
    if (inflectionDiff) return inflectionDiff;
    const exactDiff = bInfo.sourceTermExactMatchCount - aInfo.sourceTermExactMatchCount;
    if (exactDiff) return exactDiff;
    const dictionaryDiff = aInfo.dictionaryIndex - bInfo.dictionaryIndex;
    if (dictionaryDiff) return dictionaryDiff;
    const scoreDiff = (Number(b.entry.score) || 0) - (Number(a.entry.score) || 0);
    if (scoreDiff) return scoreDiff;
    const term1 = String(a.entry.term || "");
    const term2 = String(b.entry.term || "");
    const termLengthDiff = term2.length - term1.length;
    if (termLengthDiff) return termLengthDiff;
    const termDiff = term1.localeCompare(term2, "en");
    if (termDiff) return termDiff;
    return (b.entry.definitions?.length || 0) - (a.entry.definitions?.length || 0);
  }

  function compareMatches(a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.yomitan && b.yomitan) return compareYomitanMatches(a, b);
    if (a.yomitan) return 1;
    if (b.yomitan) return -1;
    const scoreDiff = (Number(b.entry.score) || 0) - (Number(a.entry.score) || 0);
    if (scoreDiff) return scoreDiff;
    const termLengthDiff = String(a.entry.term).length - String(b.entry.term).length;
    if (termLengthDiff) return termLengthDiff;
    const sequenceDiff = (Number(a.entry.sequence) || 0) - (Number(b.entry.sequence) || 0);
    if (sequenceDiff) return sequenceDiff;
    const importedDiff = (Number(a.meta.importedAt) || 0) - (Number(b.meta.importedAt) || 0);
    if (importedDiff) return importedDiff;
    return (Number(a.entry.sourceIndex) || 0) - (Number(b.entry.sourceIndex) || 0);
  }

  function appendYomitanMatches(matches, meta, metaIndex, result) {
    const bestByEntryId = new Map();
    for (const candidate of result.matches) {
      const existing = bestByEntryId.get(candidate.entry.id);
      if (isBetterYomitanCandidate(candidate, existing)) {
        bestByEntryId.set(candidate.entry.id, candidate);
      }
    }
    for (const candidate of bestByEntryId.values()) {
      matches.push({
        rank: 4,
        entry: candidate.entry,
        meta,
        metaIndex,
        yomitan: {
          maxOriginalTextLength: candidate.maxOriginalTextLength,
          textChainLength: getChainLength(candidate.textProcessorRuleChainCandidates),
          inflectionChainLength: getInflectionChainLength(
            candidate.inflectionRuleChainCandidates,
          ),
          sourceTermExactMatchCount: candidate.sourceTermExactMatchCount,
          dictionaryIndex: metaIndex,
          originalText: candidate.originalText,
          deinflectedText: candidate.deinflectedText,
          inflectionRules: candidate.inflectionRuleChainCandidates,
        },
      });
    }
  }

  function collectYomitanMatches(activeMetas, dataByMeta, text, languageHint, engine) {
    const matches = [];
    let originalTextLength = 0;
    activeMetas.forEach((meta, metaIndex) => {
      const data = dataByMeta.get(meta.id);
      if (!data?.entriesByTerm) return;
      const language = resolveLanguageForMeta(meta, text, languageHint);
      const result = engine.findTerms(text, {
        language,
        entriesByTerm: data.entriesByTerm,
      });
      if (result.originalTextLength > originalTextLength) {
        originalTextLength = result.originalTextLength;
      }
      appendYomitanMatches(matches, meta, metaIndex, result);
    });
    matches.sort(compareMatches);
    return { matches, originalTextLength };
  }

  function compareCompactCandidates(a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const indexA = a.index;
    const indexB = b.index;
    const scoreDiff =
      indexB.scores[b.entryIndex] - indexA.scores[a.entryIndex];
    if (scoreDiff) return scoreDiff;
    const termLengthDiff =
      indexA.termLengths[a.entryIndex] - indexB.termLengths[b.entryIndex];
    if (termLengthDiff) return termLengthDiff;
    const sequenceDiff =
      indexA.sequences[a.entryIndex] - indexB.sequences[b.entryIndex];
    if (sequenceDiff) return sequenceDiff;
    const importedDiff =
      (Number(a.meta.importedAt) || 0) - (Number(b.meta.importedAt) || 0);
    if (importedDiff) return importedDiff;
    return indexA.sourceIndexes[a.entryIndex] - indexB.sourceIndexes[b.entryIndex];
  }

  async function collectCompactLegacyMatches(
    meta,
    metaIndex,
    queryObj,
    { limit = Number.POSITIVE_INFINITY, onCandidateIds = null } = {},
  ) {
    const index = await loadCompactIndex(meta);
    if (!index) return [];
    const entryIndexes = collectCompactIndexEntryIndexes(index, queryObj);
    if (entryIndexes.length === 0) return [];
    const candidates = [];
    for (let order = 0; order < entryIndexes.length; order += 1) {
      const entryIndex = entryIndexes[order];
      const rank = rankCompactEntry(index, entryIndex, queryObj);
      if (rank === null) continue;
      candidates.push({
        index,
        entryIndex,
        rank,
        order,
        meta,
        metaIndex,
      });
    }
    if (candidates.length === 0) return [];
    if (typeof onCandidateIds === "function") {
      onCandidateIds(
        candidates.map((candidate) => index.entryIds[candidate.entryIndex]).filter(Boolean),
      );
    }
    candidates.sort(compareCompactCandidates);
    const selected =
      candidates.length > limit ? candidates.slice(0, limit) : candidates;
    const ids = selected
      .map((candidate) => index.entryIds[candidate.entryIndex])
      .filter(Boolean);
    if (ids.length === 0) return [];
    const entries = await store.getEntriesByIds(ids);
    const entryById = new Map(
      (Array.isArray(entries) ? entries : [])
        .filter(Boolean)
        .map((entry) => [entry.id, entry]),
    );
    const matches = [];
    for (const candidate of selected) {
      const entry = entryById.get(index.entryIds[candidate.entryIndex]);
      if (!entry) continue;
      matches.push({
        rank: candidate.rank,
        entry,
        meta: candidate.meta,
        metaIndex: candidate.metaIndex,
      });
    }
    return matches;
  }

  async function collectFastLegacyMatchesForMeta(
    meta,
    metaIndex,
    queryObj,
    options = {},
  ) {
    const folded = queryObj?.folded;
    if (!folded) return [];
    if (supportsCompactSearchIndex(store) && supportsCompactLegacy(meta)) {
      return collectCompactLegacyMatches(meta, metaIndex, queryObj, options);
    }
    if (!supportsFastLegacy(meta) && supportsLegacyScan(store)) {
      const scanned = await store.getEntriesByLegacyQuery(meta.id, queryObj);
      const matches = [];
      for (const item of Array.isArray(scanned) ? scanned : []) {
        if (!item?.entry) continue;
        const rank = Number.isFinite(item.rank)
          ? item.rank
          : rankEntryKeys(buildEntrySearchKeys(item.entry), queryObj);
        if (rank !== null) matches.push({ rank, entry: item.entry, meta, metaIndex });
      }
      return matches;
    }
    const [prefixEntries, containsEntries] = await Promise.all([
      store.getEntriesByFoldedPrefix(meta.id, folded),
      store.getEntriesByFoldedContains(meta.id, folded),
    ]);
    const seen = new Set();
    const matches = [];
    const addEntries = (entries) => {
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (!entry || seen.has(entry.id)) continue;
        seen.add(entry.id);
        const rank = rankEntryKeys(buildEntrySearchKeys(entry), queryObj);
        if (rank !== null) matches.push({ rank, entry, meta, metaIndex });
      }
    };
    addEntries(prefixEntries);
    addEntries(containsEntries);
    return matches;
  }

  async function collectLegacyMatchesForQuery(
    activeMetas,
    dataByMeta,
    queryObj,
    languageHint,
    queryText,
    fastLookup,
    { limit = Number.POSITIVE_INFINITY } = {},
  ) {
    const matches = [];
    const candidateIds = new Set();
    for (let metaIndex = 0; metaIndex < activeMetas.length; metaIndex += 1) {
      const meta = activeMetas[metaIndex];
      if (!shouldUseLegacyForMeta(meta, queryText || queryObj.cleaned, languageHint)) continue;
      if (
        fastLookup &&
        (supportsFastLegacy(meta) || supportsLegacyScan(store))
      ) {
        const metaMatches = await collectFastLegacyMatchesForMeta(
          meta,
          metaIndex,
          queryObj,
          {
            limit,
            onCandidateIds: (ids) => {
              for (const id of ids) candidateIds.add(id);
            },
          },
        );
        for (const match of metaMatches) {
          candidateIds.add(match.entry.id);
          matches.push(match);
        }
        continue;
      }
      const data = dataByMeta.get(meta.id);
      if (!data) continue;
      const legacy = getLegacyIndex(data);
      if (!legacy) continue;
      collectLegacyIndexMatches(legacy, queryObj, (rank, recordIndex) => {
        const entry = data.entries[recordIndex];
        candidateIds.add(entry.id);
        matches.push({ rank, entry, meta, metaIndex });
      });
    }
    matches.sort(compareMatches);
    return { matches, candidateIds };
  }

  async function collectYomitanMatchesFast(activeMetas, dataByMeta, text, languageHint, engine) {
    const matches = [];
    let originalTextLength = 0;
    const candidateCache = new Map();
    for (let metaIndex = 0; metaIndex < activeMetas.length; metaIndex += 1) {
      const meta = activeMetas[metaIndex];
      const language = resolveLanguageForMeta(meta, text, languageHint);
      let entriesByTerm = dataByMeta.get(meta.id)?.entriesByTerm || null;
      if (!entriesByTerm) {
        let candidates = candidateCache.get(language);
        if (!candidates) {
          candidates =
            typeof engine.getCandidateTerms === "function"
              ? engine.getCandidateTerms(text, { language })
              : [];
          candidateCache.set(language, candidates);
        }
        if (!candidates.length) continue;
        const entries = await store.getEntriesByExactTerms(meta.id, candidates);
        entriesByTerm = buildEntriesByTerm(entries);
        if (entriesByTerm.size === 0) continue;
      }
      const result = engine.findTerms(text, {
        language,
        entriesByTerm,
      });
      if (result.originalTextLength > originalTextLength) {
        originalTextLength = result.originalTextLength;
      }
      appendYomitanMatches(matches, meta, metaIndex, result);
    }
    matches.sort(compareMatches);
    return { matches, originalTextLength };
  }

  async function lookup(text, { limit = 40, includeDisabled = false, language = "" } = {}) {
    const query = createLookupQuery(text);
    if (!query.exact) {
      return {
        query: "",
        matchedQuery: "",
        matchedLength: 0,
        results: [],
        kanji: [],
        total: 0,
        dictionaryCount: 0,
      };
    }
    const effectiveLimit = Math.max(1, Math.min(200, Number(limit) || 40));
    const allMetas = await getMetas();
    const activeMetas = sortDictionaryMetas(allMetas)
      .filter((meta) => includeDisabled || meta.enabled !== false)
      .sort((a, b) => (Number(a.importedAt) || 0) - (Number(b.importedAt) || 0));
    if (activeMetas.length === 0) {
      return {
        query: query.cleaned,
        matchedQuery: "",
        matchedLength: 0,
        results: [],
        kanji: [],
        total: 0,
        dictionaryCount: 0,
      };
    }

    const cacheKey = [
      query.cleaned,
      effectiveLimit,
      includeDisabled ? "1" : "0",
      language || "",
      activeMetas
        .map(
          (meta) =>
            `${meta.id}:${meta.enabled !== false ? 1 : 0}:${meta.importedAt || 0}:${
              meta.entryCount || 0
            }:${meta.sourceLanguage || ""}:${meta.title || ""}`,
        )
        .join("|"),
    ].join("\u0000");
    const cachedResult = resultCache.get(cacheKey);
    if (cachedResult) return cachedResult;

    const fastLookup = hasFastLookupStore(store);
    const dataByMeta = new Map();
    if (!fastLookup) {
      const dataList = await Promise.all(activeMetas.map((meta) => getDictionaryData(meta)));
      activeMetas.forEach((meta, index) => dataByMeta.set(meta.id, dataList[index]));
    } else {
      const fallbackMetas = activeMetas.filter((meta) => {
        if (supportsFastLegacy(meta)) return false;
        const metaLanguage = resolveLanguageForMeta(meta, query.cleaned, language);
        if (isCjkLanguage(metaLanguage)) return false;
        return !supportsLegacyScan(store);
      });
      if (fallbackMetas.length > 0) {
        const dataList = await Promise.all(
          fallbackMetas.map((meta) => getDictionaryData(meta, { chunked: true })),
        );
        fallbackMetas.forEach((meta, index) => dataByMeta.set(meta.id, dataList[index]));
      }
    }

    const fullLegacyResult = await collectLegacyMatchesForQuery(
      activeMetas,
      dataByMeta,
      query,
      language,
      query.cleaned,
      fastLookup,
      { limit: effectiveLimit },
    );
    const legacyFullMatches = fullLegacyResult.matches;
    let legacyMatches = legacyFullMatches;
    let legacyCandidateIds = fullLegacyResult.candidateIds;
    let tokenMatchedQuery = "";
    if (legacyMatches.length === 0) {
      for (const token of query.tokens) {
        const tokenQuery = createLookupQuery(token);
        if (!tokenQuery.exact) continue;
        const tokenResult = await collectLegacyMatchesForQuery(
          activeMetas,
          dataByMeta,
          tokenQuery,
          language,
          token,
          fastLookup,
          { limit: effectiveLimit },
        );
        if (tokenResult.matches.length > 0) {
          legacyMatches = tokenResult.matches;
          legacyCandidateIds = tokenResult.candidateIds;
          tokenMatchedQuery = token;
          break;
        }
      }
    }

    const engine = await getYomitanEngine();
    const yomitanResult = fastLookup
      ? await collectYomitanMatchesFast(activeMetas, dataByMeta, query.cleaned, language, engine)
      : collectYomitanMatches(activeMetas, dataByMeta, query.cleaned, language, engine);

    const mergedById = new Map();
    for (const match of legacyMatches) {
      if (!mergedById.has(match.entry.id)) mergedById.set(match.entry.id, match);
    }
    for (const match of yomitanResult.matches) {
      if (!mergedById.has(match.entry.id)) mergedById.set(match.entry.id, match);
    }
    const matches = Array.from(mergedById.values()).sort(compareMatches);
    let yomitanOnlyCount = 0;
    for (const match of yomitanResult.matches) {
      if (!legacyCandidateIds.has(match.entry.id)) yomitanOnlyCount += 1;
    }
    const totalMatches = legacyCandidateIds.size + yomitanOnlyCount;

    let matchedQuery = query.cleaned;
    let matchedLength = Array.from(query.cleaned).length;
    if (legacyFullMatches.length === 0) {
      if (yomitanResult.matches.length > 0) {
        matchedQuery = getTextPrefixByCodePoints(query.cleaned, yomitanResult.originalTextLength);
        matchedLength = yomitanResult.originalTextLength;
      } else if (tokenMatchedQuery) {
        matchedQuery = tokenMatchedQuery;
        matchedLength = 0;
      } else if (legacyMatches.length === 0) {
        matchedQuery = query.cleaned;
        matchedLength = 0;
      }
    }

    const results = matches
      .slice(0, effectiveLimit)
      .map((match) => toEntryResult(match, match.meta));

    const kanjiMatches = [];
    const character = query.cleaned.normalize("NFC");
    if (character.length <= 2) {
      if (fastLookup) {
        for (const meta of activeMetas) {
          const entries = await store.getKanjiByCharacters(meta.id, [character]);
          for (const entry of Array.isArray(entries) ? entries : []) {
            kanjiMatches.push(toKanjiResult(entry, normalizeResultMeta(meta)));
            if (kanjiMatches.length >= 8) break;
          }
          if (kanjiMatches.length >= 8) break;
        }
      } else {
        for (const meta of activeMetas) {
          const data = dataByMeta.get(meta.id);
          if (!data?.kanji?.length) continue;
          for (const entry of data.kanji) {
            if (entry.character === character) {
              kanjiMatches.push(toKanjiResult(entry, normalizeResultMeta(meta)));
              if (kanjiMatches.length >= 8) break;
            }
          }
          if (kanjiMatches.length >= 8) break;
        }
      }
    }

    const result = {
      query: query.cleaned,
      matchedQuery: results.length || kanjiMatches.length ? matchedQuery : "",
      matchedLength: results.length || kanjiMatches.length ? matchedLength : 0,
      results,
      kanji: kanjiMatches,
      total: totalMatches,
      dictionaryCount: activeMetas.length,
    };
    rememberResult(cacheKey, result);
    return result;
  }

  function clearCache() {
    dataCache.clear();
    loadingData.clear();
    compactIndexCache.clear();
    loadingCompactIndex.clear();
    metasCache = null;
    clearResultCache();
  }

  return {
    store,
    listDictionaries,
    importFiles,
    removeDictionary,
    setDictionaryEnabled,
    lookup,
    prewarm,
    clearCache,
  };
}
