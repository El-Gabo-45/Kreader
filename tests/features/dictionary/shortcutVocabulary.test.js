import { describe, expect, it, vi } from "vitest";
import { createShortcutHandlers } from "../../../features/dictionary/dictionaryShortcut.js";
import {
  addWord,
  loadWords,
  recordLookupWord,
} from "../../../features/dictionary/vocabulary.js";

const key = (k, extra = {}) => ({
  key: k,
  preventDefault() {},
  stopImmediatePropagation() {},
  ...extra,
});

describe("atajo y vocabulario", () => {
  it("dispara combinaciones y modificadores solos", () => {
    let combo = "Ctrl+Shift+d";
    const action = vi.fn();
    const h = createShortcutHandlers(() => combo, action);
    h.keydown(key("D", { ctrlKey: true, shiftKey: true }));
    expect(action).toHaveBeenCalledTimes(1);
    combo = "Ctrl";
    h.keydown(key("Control", { ctrlKey: true }));
    h.keydown(key("c", { ctrlKey: true }));
    h.keyup(key("Control"));
    expect(action).toHaveBeenCalledTimes(1);
    h.keydown(key("Control", { ctrlKey: true }));
    h.keyup(key("Control"));
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("no duplica palabras", () => {
    localStorage.clear();
    addWord({ word: "Casa", usage: "Mi casa.", book: "A" });
    addWord({ word: "casa" });
    expect(loadWords()).toHaveLength(1);
    expect(loadWords()[0].usage).toBe("Mi casa.");
  });

  it("registra el término resuelto de una consulta y respeta el ajuste de vocabulario", () => {
    localStorage.clear();
    expect(
      recordLookupWord(
        { query: "仕事が休みでも", matchedQuery: "仕事", results: [{ term: "仕事" }] },
        { fallbackText: "仕事が休みでも", usage: "仕事が休みでも今日は休みです。", book: "Libro" },
      ),
    ).toBe(true);
    expect(loadWords()).toEqual([
      {
        word: "仕事",
        usage: "仕事が休みでも今日は休みです。",
        book: "Libro",
        mastered: false,
      },
    ]);

    expect(recordLookupWord({ query: "casa", results: [], kanji: [] })).toBe(false);

    localStorage.setItem(
      "kreader:app-settings-v1",
      JSON.stringify({ vocabularyEnabled: false }),
    );
    expect(
      recordLookupWord({ query: "casa", matchedQuery: "casa", results: [{ term: "casa" }] }),
    ).toBe(false);
    expect(loadWords()).toHaveLength(1);
  });

});
