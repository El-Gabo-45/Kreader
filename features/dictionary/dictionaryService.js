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
  createYomitanLookupEngine,
  inferLanguageFromText,
  normalizeLanguageCode,
} from "./yomitan/lookup.js";

const STARDICT_EXTENSIONS = new Set(["ifo", "idx", "dict", "dict.dz"]);
let sharedYomitanEngine = null;

function getYomitanEngine() {
  if (!sharedYomitanEngine) sharedYomitanEngine = createYomitanLookupEngine();
  return sharedYomitanEngine;
}

function buildEntriesByTerm(entries) {
  const map = new Map();
  for (const entry of entries) {
    const keys = new Set([entry.term, entry.reading]);
    for (const key of keys) {
      if (!key) continue;
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push(entry);
    }
  }
  return map;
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
    stored.push({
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
    });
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

  async function listDictionaries() {
    return sortDictionaryMetas(await store.getAllDictionaries());
  }

  async function existingTitles() {
    const metas = await store.getAllDictionaries();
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
      };
      await store.putDictionaryData(meta, entries, kanji);
      dataCache.set(id, {
        entries,
        keys: entries.map(buildEntrySearchKeys),
        entriesByTerm: buildEntriesByTerm(entries),
        kanji,
      });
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
    return true;
  }

  async function setDictionaryEnabled(id, enabled) {
    const meta = await store.getDictionary(id);
    if (!meta) {
      throw new DictionaryError(t("dictionary.notInstalled"), "missing");
    }
    const updated = { ...meta, enabled: Boolean(enabled) };
    await store.putDictionary(updated);
    return updated;
  }

  async function getDictionaryData(meta) {
    const cached = dataCache.get(meta.id);
    if (cached) return cached;
    const [entries, kanji] = await Promise.all([
      store.getEntries(meta.id),
      store.getKanji(meta.id),
    ]);
    const data = {
      entries,
      keys: entries.map(buildEntrySearchKeys),
      entriesByTerm: buildEntriesByTerm(entries),
      kanji,
    };
    dataCache.set(meta.id, data);
    return data;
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

  function collectMatches(activeMetas, dataByMeta, queryObj) {
    const matches = [];
    activeMetas.forEach((meta, metaIndex) => {
      const data = dataByMeta.get(meta.id);
      if (!data) return;
      for (let index = 0; index < data.entries.length; index += 1) {
        const rank = rankEntryKeys(data.keys[index], queryObj);
        if (rank === null) continue;
        matches.push({ rank, entry: data.entries[index], meta, metaIndex });
      }
    });
    matches.sort(compareMatches);
    return matches;
  }

  function collectYomitanMatches(activeMetas, dataByMeta, text, languageHint) {
    const engine = getYomitanEngine();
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
    });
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
    const allMetas = await store.getAllDictionaries();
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

    const dataList = await Promise.all(activeMetas.map((meta) => getDictionaryData(meta)));
    const dataByMeta = new Map(activeMetas.map((meta, index) => [meta.id, dataList[index]]));

    const legacyFullMatches = collectMatches(activeMetas, dataByMeta, query);
    let legacyMatches = legacyFullMatches;
    let tokenMatchedQuery = "";
    if (legacyMatches.length === 0) {
      for (const token of query.tokens) {
        const tokenQuery = createLookupQuery(token);
        if (!tokenQuery.exact) continue;
        const tokenMatches = collectMatches(activeMetas, dataByMeta, tokenQuery);
        if (tokenMatches.length > 0) {
          legacyMatches = tokenMatches;
          tokenMatchedQuery = token;
          break;
        }
      }
    }

    const yomitanResult = collectYomitanMatches(activeMetas, dataByMeta, query.cleaned, language);

    const mergedById = new Map();
    for (const match of legacyMatches) {
      if (!mergedById.has(match.entry.id)) mergedById.set(match.entry.id, match);
    }
    for (const match of yomitanResult.matches) {
      if (!mergedById.has(match.entry.id)) mergedById.set(match.entry.id, match);
    }
    const matches = Array.from(mergedById.values()).sort(compareMatches);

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

    const effectiveLimit = Math.max(1, Math.min(200, Number(limit) || 40));
    const results = matches
      .slice(0, effectiveLimit)
      .map((match) => toEntryResult(match, match.meta));

    const kanjiMatches = [];
    const character = query.cleaned.normalize("NFC");
    if (character.length <= 2) {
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

    return {
      query: query.cleaned,
      matchedQuery: results.length || kanjiMatches.length ? matchedQuery : "",
      matchedLength: results.length || kanjiMatches.length ? matchedLength : 0,
      results,
      kanji: kanjiMatches,
      total: matches.length,
      dictionaryCount: activeMetas.length,
    };
  }

  function clearCache() {
    dataCache.clear();
  }

  return {
    store,
    listDictionaries,
    importFiles,
    removeDictionary,
    setDictionaryEnabled,
    lookup,
    clearCache,
  };
}
