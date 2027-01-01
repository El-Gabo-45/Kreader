import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  addWord,
  loadWords,
  recordLookupWord,
  VOCABULARY_KEY,
} from "../../../features/dictionary/vocabulary.js";
import {
  FLASHCARDS_KEY,
  initFlashcards,
  loadFlashcards,
  syncFlashcardsFromVocabulary,
  upsertFlashcard,
} from "../../../features/dictionary/flashcards.js";
import { syncFlashcardsFromWords } from "../../../features/dictionary/flashcardStore.js";

function mountToolbar() {
  document.body.innerHTML = `
    <button id="flashcards-btn" aria-expanded="false"></button>
  `;
  return {
    toggle: document.getElementById("flashcards-btn"),
  };
}

describe("flashcards", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("crea una tarjeta al guardar una palabra revisada sin duplicarla", () => {
    expect(
      recordLookupWord(
        {
          query: "仕事が休みでも",
          matchedQuery: "仕事",
          results: [
            {
              term: "仕事",
              definitions: ["Trabajo, empleo"],
            },
          ],
        },
        { usage: "仕事が休みでも今日は休みです。", book: "Libro" },
      ),
    ).toBe(true);

    expect(loadWords().map((item) => item.word)).toEqual(["仕事"]);
    expect(loadFlashcards()).toEqual([
      {
        word: "仕事",
        usage: "仕事が休みでも今日は休みです。",
        book: "Libro",
        definition: "Trabajo, empleo",
      },
    ]);

    expect(
      upsertFlashcard({
        word: "casa",
        usage: "Mi casa.",
        book: "A",
      }),
    ).not.toBeNull();
    expect(
      upsertFlashcard({
        word: "CASA",
      }),
    ).not.toBeNull();
    expect(loadFlashcards().map((item) => item.word.toLowerCase())).toEqual(["casa", "仕事"]);
    expect(loadFlashcards().find((item) => item.word.toLowerCase() === "casa")).toMatchObject({
      usage: "Mi casa.",
      book: "A",
    });
  });

  it("añade tarjetas para palabras que ya estaban en el vocabulario", () => {
    localStorage.setItem(
      "kreader:vocabulary-v1",
      JSON.stringify([{ word: "libro", usage: "Un libro.", book: "B", mastered: true }]),
    );
    expect(localStorage.getItem(FLASHCARDS_KEY)).toBeNull();

    syncFlashcardsFromVocabulary();

    expect(loadFlashcards()).toEqual([
      {
        word: "libro",
        usage: "Un libro.",
        book: "B",
        definition: "",
      },
    ]);
  });

  it("sincroniza en lote con una sola lectura/escritura y sin reescribir si no cambia", () => {
    const store = new Map();
    let reads = 0;
    let writes = 0;
    const storage = {
      getItem: (key) => {
        reads += 1;
        return store.has(key) ? store.get(key) : null;
      },
      setItem: (key, value) => {
        writes += 1;
        store.set(key, String(value));
      },
    };
    store.set(
      FLASHCARDS_KEY,
      JSON.stringify([
        { word: "Libro", usage: "Un libro.", book: "A", definition: "Obra impresa." },
      ]),
    );
    const words = Array.from({ length: 1999 }, (_, index) => ({
      word: `palabra-${index}`,
      usage: `Uso de la palabra ${index}.`,
      book: "B",
    }));
    words.push({ word: "libro" });

    const cards = syncFlashcardsFromWords(words, storage);
    expect(cards).toHaveLength(2000);
    expect(reads).toBe(1);
    expect(writes).toBe(1);
    const existing = cards.find((card) => card.word.toLowerCase() === "libro");
    expect(existing).toMatchObject({
      usage: "Un libro.",
      book: "A",
      definition: "Obra impresa.",
    });

    syncFlashcardsFromWords(cards, storage);
    expect(reads).toBe(2);
    expect(writes).toBe(1);
  });

  it("no bloquea el arranque: difiere la migración del vocabulario al tiempo libre", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    localStorage.setItem(
      VOCABULARY_KEY,
      JSON.stringify([{ word: "libro", usage: "Un libro.", book: "B", mastered: true }]),
    );
    const { toggle } = mountToolbar();
    const panelController = initFlashcards({ toggleButton: toggle });

    expect(localStorage.getItem(FLASHCARDS_KEY)).toBeNull();
    vi.advanceTimersByTime(300);
    expect(loadFlashcards()).toEqual([
      { word: "libro", usage: "Un libro.", book: "B", definition: "" },
    ]);
    panelController.destroy();
  });

  it("al abrir el panel sincroniza de inmediato el vocabulario pendiente", () => {
    localStorage.setItem(
      VOCABULARY_KEY,
      JSON.stringify([{ word: "casa", usage: "Mi casa.", book: "A", mastered: false }]),
    );
    const { toggle } = mountToolbar();
    const panelController = initFlashcards({ toggleButton: toggle });

    toggle.click();
    expect(loadFlashcards().map((card) => card.word)).toEqual(["casa"]);
    expect(document.querySelector(".flashcards__word").textContent).toBe("casa");
    panelController.destroy();
  });

  it("abre el panel, muestra la tarjeta, revela la respuesta y navega", () => {
    addWord({ word: "casa", usage: "Mi casa.", book: "A" });
    addWord({ word: "perro", usage: "El perro corre.", book: "B" });
    const { toggle } = mountToolbar();
    const panelController = initFlashcards({ toggleButton: toggle });

    toggle.click();
    const panel = document.getElementById("flashcards-panel");
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.querySelector(".flashcards__word").textContent).toBe("perro");
    expect(panel.querySelector(".flashcards__answer").hidden).toBe(true);

    panel.querySelector(".flashcards__card").click();
    expect(panel.querySelector(".flashcards__answer").hidden).toBe(false);
    expect(panel.querySelector(".flashcards__usage").textContent).toBe("El perro corre.");

    const next = Array.from(panel.querySelectorAll("button")).find(
      (button) => button.textContent === "Siguiente",
    );
    next.click();
    expect(panel.querySelector(".flashcards__word").textContent).toBe("casa");
    expect(panel.querySelector(".flashcards__answer").hidden).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel.hidden).toBe(true);
    panelController.destroy();
  });

  it("muestra un estado vacío y el botón de vocabulario ya no abre tarjetas", () => {
    const parsed = new DOMParser().parseFromString(
      '<div id="vocabulary-panel"></div><button id="flashcards-btn"></button>',
      "text/html",
    );
    const { toggle } = mountToolbar();
    document.body.append(parsed.body.firstChild);
    const panelController = initFlashcards({ toggleButton: toggle });
    toggle.click();
    const panel = document.getElementById("flashcards-panel");
    expect(panel.textContent).toContain("Aún no hay tarjetas");
    panelController.destroy();
  });
});
