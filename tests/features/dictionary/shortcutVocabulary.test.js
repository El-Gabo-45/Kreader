import { describe, expect, it, vi } from "vitest";
import { createShortcutHandlers } from "../../../features/dictionary/dictionaryShortcut.js";
import { addWord, loadWords } from "../../../features/dictionary/vocabulary.js";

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
});
