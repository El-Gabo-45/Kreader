import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  createDictionaryHighlighter,
  DICTIONARY_HIGHLIGHT_NAME,
} from "../../../features/dictionary/dictionaryHighlighter.js";

function installHighlightApi(targetWindow, rangesOut = null) {
  const registry = new Map();
  const api = {
    set: vi.fn((name, highlight) => registry.set(name, highlight)),
    delete: vi.fn((name) => registry.delete(name)),
  };
  const previousCss = targetWindow.CSS;
  const previousHighlight = targetWindow.Highlight;
  Object.defineProperty(targetWindow, "CSS", {
    configurable: true,
    value: { ...previousCss, highlights: api },
  });
  targetWindow.Highlight = class {
    constructor(...ranges) {
      this.ranges = ranges;
      if (rangesOut) rangesOut.push(...ranges);
    }
  };
  return {
    registry,
    api,
    restore() {
      Object.defineProperty(targetWindow, "CSS", { configurable: true, value: previousCss });
      targetWindow.Highlight = previousHighlight;
    },
  };
}

describe("dictionaryHighlighter", () => {
  let highlighter;

  beforeEach(() => {
    document.body.innerHTML = "";
    highlighter = createDictionaryHighlighter({ document });
  });

  afterEach(() => {
    highlighter?.destroy();
    highlighter = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("resalta el rango con CSS Custom Highlight API y lo limpia al cerrar", () => {
    const mock = installHighlightApi(window);
    try {
      const text = document.createTextNode("palabra");
      document.body.append(text);
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 7);

      expect(highlighter.show(range, document)).toBe(true);
      expect(mock.api.set).toHaveBeenCalledWith(
        DICTIONARY_HIGHLIGHT_NAME,
        expect.any(window.Highlight),
      );
      const highlight = mock.registry.get(DICTIONARY_HIGHLIGHT_NAME);
      expect(highlight.ranges).toHaveLength(1);
      expect(highlight.ranges[0].toString()).toBe("palabra");
      expect(
        document.querySelector("style[data-kreader-dictionary-highlight-style]"),
      ).not.toBeNull();

      highlighter.clear();
      expect(mock.api.delete).toHaveBeenCalledWith(DICTIONARY_HIGHLIGHT_NAME);
      expect(mock.registry.has(DICTIONARY_HIGHLIGHT_NAME)).toBe(false);
      expect(highlighter.getActive()).toBeNull();
    } finally {
      mock.restore();
    }
  });

  it("usa el registro CSS del iframe EPUB", () => {
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const doc = iframe.contentDocument;
    const text = doc.createTextNode("casa");
    doc.body.append(text);
    const range = doc.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 4);
    const mock = installHighlightApi(iframe.contentWindow);
    try {
      expect(highlighter.show(range, doc)).toBe(true);
      expect(mock.registry.get(DICTIONARY_HIGHLIGHT_NAME).ranges[0].toString()).toBe("casa");
      expect(doc.querySelector("style[data-kreader-dictionary-highlight-style]")).not.toBeNull();

      highlighter.clear();
      expect(mock.registry.has(DICTIONARY_HIGHLIGHT_NAME)).toBe(false);
    } finally {
      mock.restore();
    }
  });

  it("dibuja un overlay de respaldo y lo elimina al limpiar", () => {
    const range = {
      starts: null,
      startContainer: null,
      getClientRects: () => [{ left: 10, top: 20, width: 30, height: 12 }],
    };
    expect(highlighter.show(range, document)).toBe(true);
    const overlay = document.querySelector(".kreader-dictionary-highlight-layer");
    expect(overlay).not.toBeNull();
    expect(overlay.querySelectorAll(".kreader-dictionary-highlight-rect")).toHaveLength(1);

    highlighter.clear();
    expect(document.querySelector(".kreader-dictionary-highlight-layer")).toBeNull();
  });
});
