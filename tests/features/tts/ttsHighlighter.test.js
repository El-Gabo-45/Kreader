import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { createTtsHighlighter, TTS_HIGHLIGHT_NAME } from "../../../features/tts/ttsHighlighter.js";

function makeRange() {
  return {
    getClientRects: () => [{ left: 10, top: 20, width: 30, height: 12 }],
  };
}

describe("ttsHighlighter", () => {
  let highlighter;

  beforeEach(() => {
    document.body.innerHTML = "";
    highlighter = createTtsHighlighter({ document });
  });

  afterEach(() => {
    highlighter?.destroy();
    highlighter = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("usa CSS Custom Highlight API cuando está disponible y la limpia al terminar", () => {
    const registry = new Map();
    const api = {
      set: vi.fn((name, highlight) => registry.set(name, highlight)),
      delete: vi.fn((name) => registry.delete(name)),
    };
    const previousCss = window.CSS;
    const previousHighlight = window.Highlight;
    Object.defineProperty(window, "CSS", {
      configurable: true,
      value: { ...previousCss, highlights: api },
    });
    window.Highlight = class {
      constructor(...ranges) {
        this.ranges = ranges;
      }
    };

    try {
      const range = makeRange();
      expect(highlighter.show([{ range, doc: document }])).toBe(true);
      expect(api.set).toHaveBeenCalledWith(TTS_HIGHLIGHT_NAME, expect.any(window.Highlight));
      expect(registry.get(TTS_HIGHLIGHT_NAME).ranges).toEqual([range]);
      expect(document.querySelector("style[data-kreader-tts-highlight-style]")).not.toBeNull();

      highlighter.clear();
      expect(api.delete).toHaveBeenCalledWith(TTS_HIGHLIGHT_NAME);
      expect(registry.has(TTS_HIGHLIGHT_NAME)).toBe(false);
      expect(document.querySelector(".kreader-tts-highlight-layer")).toBeNull();
    } finally {
      Object.defineProperty(window, "CSS", { configurable: true, value: previousCss });
      window.Highlight = previousHighlight;
    }
  });

  it("escucha scroll y resize del iframe cuando usa el respaldo", () => {
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.body.innerHTML = "<p>Texto del iframe</p>";
    const range = doc.createRange();
    range.selectNodeContents(doc.body.firstChild);
    const win = doc.defaultView;
    const addSpy = vi.spyOn(win, "addEventListener");
    const removeSpy = vi.spyOn(win, "removeEventListener");

    expect(highlighter.show([{ range, doc }])).toBe(true);
    expect(addSpy).toHaveBeenCalledWith("scroll", expect.any(Function), true);
    expect(addSpy).toHaveBeenCalledWith("resize", expect.any(Function));

    highlighter.clear();
    expect(removeSpy).toHaveBeenCalledWith("scroll", expect.any(Function), true);
    expect(removeSpy).toHaveBeenCalledWith("resize", expect.any(Function));
  });

  it("dibuja un overlay fijo de respaldo y lo elimina al limpiar", () => {
    const range = makeRange();
    expect(highlighter.show([{ range, doc: document }])).toBe(true);
    const overlay = document.querySelector(".kreader-tts-highlight-layer");
    expect(overlay).not.toBeNull();
    expect(overlay.querySelectorAll(".kreader-tts-highlight-rect")).toHaveLength(1);

    highlighter.clear();
    expect(document.querySelector(".kreader-tts-highlight-layer")).toBeNull();
    expect(highlighter.getActive()).toEqual([]);
  });
});
