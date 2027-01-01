/**
 * Índice compacto de búsqueda para diccionarios: guarda solo las claves
 * plegadas, sus referencias a entradas y los metadatos mínimos para rankear
 * sin cargar las definiciones completas. Permite resolver coincidencias
 * exactas, por prefijo y por subcadena en memoria sin recorrer todo
 * IndexedDB en cada consulta.
 */

import { buildEntrySearchKeys, rankEntryKeys } from "./dictionaryModel.js";

export const COMPACT_SEARCH_INDEX_VERSION = 2;
export const SEARCH_INDEX_VERSION = 3;

const NO_KEY_INDEX = 0xffffffff;

function addPosting(map, key) {
  if (!key) return NO_KEY_INDEX;
  let keyId = map.get(key);
  if (keyId === undefined) {
    keyId = map.size;
    map.set(key, keyId);
  }
  return keyId;
}

function appendPosting(buckets, keyId, entryIndex) {
  const existing = buckets[keyId];
  if (existing === undefined) {
    buckets[keyId] = entryIndex;
  } else if (Array.isArray(existing)) {
    existing.push(entryIndex);
  } else {
    buckets[keyId] = [existing, entryIndex];
  }
}

function toUint32Array(value, expectedLength = null) {
  const array = value instanceof Uint32Array ? value : Uint32Array.from(value || []);
  if (expectedLength !== null && array.length !== expectedLength) return null;
  return array;
}

function toFloat64Array(value, expectedLength = null) {
  const array = value instanceof Float64Array ? value : Float64Array.from(value || []);
  if (expectedLength !== null && array.length !== expectedLength) return null;
  return array;
}

function restoreDiffMap(indexes, values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const keys = toUint32Array(indexes, values.length);
  if (!keys) return null;
  const map = new Map();
  for (let index = 0; index < values.length; index += 1) {
    map.set(keys[index], String(values[index]));
  }
  return map;
}

/**
 * Construye el registro persistible a partir de las entradas del diccionario.
 * Las claves se ordenan una sola vez y se concatenan para que la búsqueda por
 * subcadena use indexOf sobre una única cadena compacta.
 */
export function createCompactSearchIndex(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const entryCount = list.length;
  const entryIds = Array(entryCount);
  const termLengths = new Uint32Array(entryCount);
  const scores = new Float64Array(entryCount);
  const sequences = new Float64Array(entryCount);
  const sourceIndexes = new Float64Array(entryCount);
  const termKeyIds = new Uint32Array(entryCount);
  const readingKeyIds = new Uint32Array(entryCount);
  const rawTermDiffIndexes = [];
  const rawTermDiffValues = [];
  const rawReadingDiffIndexes = [];
  const rawReadingDiffValues = [];

  const keyIdByKey = new Map();
  const keysById = [];
  const buckets = [];

  const visitKey = (key, entryIndex) => {
    if (!key) return NO_KEY_INDEX;
    let keyId = keyIdByKey.get(key);
    if (keyId === undefined) {
      keyId = addPosting(keyIdByKey, key);
      keysById.push(key);
      buckets.push(undefined);
    }
    appendPosting(buckets, keyId, entryIndex);
    return keyId;
  };

  for (let index = 0; index < entryCount; index += 1) {
    const entry = list[index];
    entryIds[index] = entry?.id;
    termLengths[index] = String(entry?.term ?? "").length;
    const score = Number(entry?.score);
    scores[index] = score || 0;
    const sequence = Number(entry?.sequence);
    sequences[index] = sequence || 0;
    const sourceIndex = Number(entry?.sourceIndex);
    sourceIndexes[index] = sourceIndex || 0;

    const keys = buildEntrySearchKeys(entry);
    termKeyIds[index] = visitKey(keys.foldTerm, index);
    if (keys.foldReading && keys.foldReading !== keys.foldTerm) {
      readingKeyIds[index] = visitKey(keys.foldReading, index);
    } else if (keys.foldReading) {
      readingKeyIds[index] = termKeyIds[index];
    } else {
      readingKeyIds[index] = NO_KEY_INDEX;
    }

    if (keys.term && keys.term !== keys.foldTerm) {
      rawTermDiffIndexes.push(index);
      rawTermDiffValues.push(keys.term);
    }
    if (keys.reading && keys.reading !== keys.foldReading) {
      rawReadingDiffIndexes.push(index);
      rawReadingDiffValues.push(keys.reading);
    }
  }

  const keyCount = keysById.length;
  const order = Array(keyCount);
  for (let index = 0; index < keyCount; index += 1) order[index] = index;
  order.sort((a, b) => {
    const keyA = keysById[a];
    const keyB = keysById[b];
    if (keyA < keyB) return -1;
    if (keyA > keyB) return 1;
    return 0;
  });

  const sortedKeys = Array(keyCount);
  const keyOffsets = new Uint32Array(keyCount);
  const postingOffsets = new Uint32Array(keyCount + 1);
  const oldToNew = new Uint32Array(keyCount);
  let textOffset = 0;
  let postingTotal = 0;
  for (let newIndex = 0; newIndex < keyCount; newIndex += 1) {
    const oldIndex = order[newIndex];
    const key = keysById[oldIndex];
    oldToNew[oldIndex] = newIndex;
    sortedKeys[newIndex] = key;
    keyOffsets[newIndex] = textOffset;
    textOffset += key.length + 1;
    postingOffsets[newIndex] = postingTotal;
    const bucket = buckets[oldIndex];
    postingTotal += Array.isArray(bucket) ? bucket.length : 1;
  }
  postingOffsets[keyCount] = postingTotal;

  const postings = new Uint32Array(postingTotal);
  let postingIndex = 0;
  for (let newIndex = 0; newIndex < keyCount; newIndex += 1) {
    const bucket = buckets[order[newIndex]];
    if (Array.isArray(bucket)) {
      for (const entryIndex of bucket) postings[postingIndex++] = entryIndex;
    } else {
      postings[postingIndex++] = bucket;
    }
  }

  const termKeyIndexes = new Uint32Array(entryCount);
  const readingKeyIndexes = new Uint32Array(entryCount);
  for (let index = 0; index < entryCount; index += 1) {
    termKeyIndexes[index] =
      termKeyIds[index] === NO_KEY_INDEX ? NO_KEY_INDEX : oldToNew[termKeyIds[index]];
    readingKeyIndexes[index] =
      readingKeyIds[index] === NO_KEY_INDEX ? NO_KEY_INDEX : oldToNew[readingKeyIds[index]];
  }

  return {
    version: COMPACT_SEARCH_INDEX_VERSION,
    entryIds,
    joinedKeys: sortedKeys.join("\n"),
    keyOffsets,
    postingOffsets,
    postings,
    termKeyIndexes,
    readingKeyIndexes,
    termLengths,
    scores,
    sequences,
    sourceIndexes,
    rawTermDiffIndexes: Uint32Array.from(rawTermDiffIndexes),
    rawTermDiffValues,
    rawReadingDiffIndexes: Uint32Array.from(rawReadingDiffIndexes),
    rawReadingDiffValues,
  };
}

/**
 * Prepara un registro cargado de IndexedDB para consultarlo en memoria.
 * Se guarda en caché por diccionario; las claves individuales se reconstruyen
 * a partir de la cadena concatenada para no duplicarlas en disco.
 */
export function prepareCompactSearchIndex(raw) {
  if (
    !raw ||
    raw.version !== COMPACT_SEARCH_INDEX_VERSION ||
    !Array.isArray(raw.entryIds) ||
    typeof raw.joinedKeys !== "string"
  ) {
    return null;
  }
  const entryCount = raw.entryIds.length;
  const keyOffsets = toUint32Array(raw.keyOffsets);
  const postingOffsets = toUint32Array(raw.postingOffsets);
  const postings = toUint32Array(raw.postings);
  const termKeyIndexes = toUint32Array(raw.termKeyIndexes, entryCount);
  const readingKeyIndexes = toUint32Array(raw.readingKeyIndexes, entryCount);
  const termLengths = toUint32Array(raw.termLengths, entryCount);
  const scores = toFloat64Array(raw.scores, entryCount);
  const sequences = toFloat64Array(raw.sequences, entryCount);
  const sourceIndexes = toFloat64Array(raw.sourceIndexes, entryCount);
  if (
    !keyOffsets ||
    !postingOffsets ||
    !postings ||
    !termKeyIndexes ||
    !readingKeyIndexes ||
    !termLengths ||
    !scores ||
    !sequences ||
    !sourceIndexes
  ) {
    return null;
  }
  const keyCount = keyOffsets.length;
  const sortedKeys = Array(keyCount);
  for (let index = 0; index < keyCount; index += 1) {
    const start = keyOffsets[index];
    const end = index + 1 < keyCount ? keyOffsets[index + 1] - 1 : raw.joinedKeys.length;
    sortedKeys[index] = raw.joinedKeys.slice(start, end);
  }
  const rawTermDiffs = restoreDiffMap(raw.rawTermDiffIndexes, raw.rawTermDiffValues);
  const rawReadingDiffs = restoreDiffMap(raw.rawReadingDiffIndexes, raw.rawReadingDiffValues);
  if (
    rawTermDiffs === null &&
    Array.isArray(raw.rawTermDiffValues) &&
    raw.rawTermDiffValues.length
  ) {
    return null;
  }
  if (
    rawReadingDiffs === null &&
    Array.isArray(raw.rawReadingDiffValues) &&
    raw.rawReadingDiffValues.length
  ) {
    return null;
  }
  return {
    version: raw.version,
    entryIds: raw.entryIds,
    joinedKeys: raw.joinedKeys,
    keyOffsets,
    postingOffsets,
    postings,
    sortedKeys,
    termKeyIndexes,
    readingKeyIndexes,
    termLengths,
    scores,
    sequences,
    sourceIndexes,
    rawTermDiffs,
    rawReadingDiffs,
  };
}

function findKeyIndexAtOffset(keyOffsets, position) {
  let low = 0;
  let high = keyOffsets.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (keyOffsets[middle] <= position) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * Devuelve los índices de entradas candidatas para una consulta plegada.
 * Se incluyen coincidencias exactas, por prefijo y por subcadena, igual que
 * en la búsqueda anterior; el servicio se encarga de rankear y deduplicar.
 */
export function collectCompactIndexEntryIndexes(index, queryObj) {
  const folded = queryObj?.folded;
  if (!index || !folded || index.sortedKeys.length === 0) return [];
  const { sortedKeys, joinedKeys, keyOffsets, postingOffsets, postings } = index;
  const matched = new Set();

  const visitKey = (keyIndex) => {
    const start = postingOffsets[keyIndex];
    const end = postingOffsets[keyIndex + 1];
    for (let position = start; position < end; position += 1) {
      matched.add(postings[position]);
    }
  };

  let low = 0;
  let high = sortedKeys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedKeys[middle] < folded) low = middle + 1;
    else high = middle;
  }
  for (let indexKey = low; indexKey < sortedKeys.length; indexKey += 1) {
    if (!sortedKeys[indexKey].startsWith(folded)) break;
    visitKey(indexKey);
  }

  let position = joinedKeys.indexOf(folded);
  let lastKeyIndex = -1;
  while (position !== -1) {
    const keyIndex = findKeyIndexAtOffset(keyOffsets, position);
    if (keyIndex !== lastKeyIndex) {
      visitKey(keyIndex);
      lastKeyIndex = keyIndex;
    }
    position = joinedKeys.indexOf(folded, position + 1);
  }

  return Array.from(matched);
}

/**
 * Reconstruye las claves de una entrada y calcula su prioridad de búsqueda
 * sin necesidad de leer la entrada completa desde IndexedDB.
 */
export function rankCompactEntry(index, entryIndex, queryObj) {
  if (!index || entryIndex < 0 || entryIndex >= index.entryIds.length) return null;
  const termKeyIndex = index.termKeyIndexes[entryIndex];
  const termFold = termKeyIndex === NO_KEY_INDEX ? "" : index.sortedKeys[termKeyIndex] || "";
  const readingKeyIndex = index.readingKeyIndexes[entryIndex];
  const readingFold =
    readingKeyIndex === NO_KEY_INDEX ? "" : index.sortedKeys[readingKeyIndex] || "";
  const term = index.rawTermDiffs?.get(entryIndex) ?? termFold;
  const reading = index.rawReadingDiffs?.get(entryIndex) ?? readingFold;
  return rankEntryKeys(
    {
      term,
      reading,
      foldTerm: termFold,
      foldReading: readingFold,
    },
    queryObj,
  );
}
