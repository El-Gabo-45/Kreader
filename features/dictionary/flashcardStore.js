/**
 * Almacén local de tarjetas de estudio creadas a partir de las palabras
 * revisadas en el vocabulario.
 */

export const FLASHCARDS_KEY = "kreader:flashcards-v1";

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
  if (!clean || clean.length > 60) return null;
  const list = loadFlashcards(storage);
  const oldIndex = list.findIndex((item) => sameWord(item.word, clean));
  const old = oldIndex >= 0 ? list[oldIndex] : null;
  const item = {
    word: clean,
    usage: usage || old?.usage || "",
    book: usage ? book : (old?.book ?? book),
    definition: definition || old?.definition || "",
  };
  const next =
    oldIndex >= 0
      ? list.map((entry, index) => (index === oldIndex ? item : entry))
      : [item, ...list];
  saveFlashcards(next.slice(0, 2000), storage);
  return item;
}

export function removeFlashcard(word, storage = localStorage) {
  const list = loadFlashcards(storage);
  const next = list.filter((item) => !sameWord(item.word, word));
  if (next.length === list.length) return false;
  saveFlashcards(next, storage);
  return true;
}

/** Añade al mazo las palabras que ya estaban guardadas antes de esta función. */
export function syncFlashcardsFromWords(words = [], storage = localStorage) {
  for (const word of Array.isArray(words) ? words : []) {
    if (!word?.word) continue;
    upsertFlashcard(
      {
        word: word.word,
        usage: word.usage,
        book: word.book,
        definition: word.definition,
      },
      storage,
    );
  }
  return loadFlashcards(storage);
}
