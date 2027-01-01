/**
 * Almacén local de tarjetas de estudio creadas a partir de las palabras
 * revisadas en el vocabulario.
 */

export const FLASHCARDS_KEY = "kreader:flashcards-v1";

const MAX_FLASHCARDS = 2000;
const MAX_WORD_LENGTH = 60;

function sameWord(a, b) {
  return (
    String(a ?? "")
      .trim()
      .toLowerCase() ===
    String(b ?? "")
      .trim()
      .toLowerCase()
  );
}

function sameCard(a, b) {
  return (
    a.word === b.word && a.usage === b.usage && a.book === b.book && a.definition === b.definition
  );
}

function buildCard({ word, usage = "", book = "", definition = "" }, old = null) {
  return {
    word,
    usage: usage || old?.usage || "",
    book: usage ? book : (old?.book ?? book),
    definition: definition || old?.definition || "",
  };
}

export function loadFlashcards(storage = localStorage) {
  try {
    const list = JSON.parse(storage.getItem(FLASHCARDS_KEY));
    return Array.isArray(list) ? list.filter((item) => item && String(item.word || "").trim()) : [];
  } catch {
    return [];
  }
}

export function saveFlashcards(list, storage = localStorage) {
  try {
    storage.setItem(FLASHCARDS_KEY, JSON.stringify(list));
  } catch {
    // Almacenamiento lleno o bloqueado.
  }
}

/** Crea o actualiza la tarjeta de una palabra revisada sin duplicarla. */
export function upsertFlashcard(
  { word, usage = "", book = "", definition = "" },
  storage = localStorage,
) {
  const clean = String(word ?? "").trim();
  if (!clean || clean.length > MAX_WORD_LENGTH) return null;
  const list = loadFlashcards(storage);
  const oldIndex = list.findIndex((item) => sameWord(item.word, clean));
  const old = oldIndex >= 0 ? list[oldIndex] : null;
  const item = buildCard({ word: clean, usage, book, definition }, old);
  const next =
    oldIndex >= 0
      ? list.map((entry, index) => (index === oldIndex ? item : entry))
      : [item, ...list];
  const limited = next.slice(0, MAX_FLASHCARDS);
  if (!old || !sameCard(old, item) || limited.length !== list.length) {
    saveFlashcards(limited, storage);
  }
  return item;
}

export function removeFlashcard(word, storage = localStorage) {
  const list = loadFlashcards(storage);
  const next = list.filter((item) => !sameWord(item.word, word));
  if (next.length === list.length) return false;
  saveFlashcards(next, storage);
  return true;
}

/**
 * Añade al mazo las palabras que ya estaban guardadas antes de esta función.
 * Lee y escribe `localStorage` una sola vez y solo guarda si hubo cambios.
 */
export function syncFlashcardsFromWords(words = [], storage = localStorage) {
  const list = loadFlashcards(storage);
  const input = Array.isArray(words) ? words : [];
  const indexByKey = new Map();
  for (let index = 0; index < list.length; index += 1) {
    const key = String(list[index].word).trim().toLowerCase();
    if (!indexByKey.has(key)) indexByKey.set(key, index);
  }

  const newCards = [];
  const newByKey = new Map();
  let changed = false;
  let hadValidWord = false;

  for (const word of input) {
    if (!word?.word) continue;
    const clean = String(word.word).trim();
    if (!clean || clean.length > MAX_WORD_LENGTH) continue;
    hadValidWord = true;
    const key = clean.toLowerCase();
    const fields = {
      word: clean,
      usage: word.usage,
      book: word.book,
      definition: word.definition,
    };
    const existingIndex = indexByKey.get(key);
    if (existingIndex !== undefined) {
      const old = list[existingIndex];
      const item = buildCard(fields, old);
      if (!sameCard(old, item)) {
        list[existingIndex] = item;
        changed = true;
      }
      continue;
    }
    const pending = newByKey.get(key) || null;
    const item = buildCard(fields, pending);
    if (pending) {
      if (!sameCard(pending, item)) {
        Object.assign(pending, item);
        changed = true;
      }
    } else {
      newCards.push(item);
      newByKey.set(key, item);
      changed = true;
    }
  }

  if (!hadValidWord) return list;

  // Cada tarjeta nueva se antepone en orden inverso al de lectura, igual que
  // haría una secuencia de `upsertFlashcard`.
  const next = [...newCards.reverse(), ...list].slice(0, MAX_FLASHCARDS);
  if (changed || next.length !== list.length) saveFlashcards(next, storage);
  return next;
}
