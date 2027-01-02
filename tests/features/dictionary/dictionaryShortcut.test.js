import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  attachShortcutDocument,
  initDictionaryShortcut,
} from "../../../features/dictionary/dictionaryShortcut.js";
import {
  clearDictionaryHighlight,
  DICTIONARY_HIGHLIGHT_NAME,
} from "../../../features/dictionary/dictionaryHighlighter.js";
import { loadWords } from "../../../features/dictionary/vocabulary.js";

const SHIFT_DOWN = {
  key: "Shift",
  code: "ShiftLeft",
  shiftKey: true,
  bubbles: true,
  cancelable: true,
};
const SHIFT_UP = {
  key: "Shift",
  code: "ShiftLeft",
  shiftKey: false,
  bubbles: true,
  cancelable: true,
};
const RECT = {
  left: 50,
  top: 20,
  right: 90,
  bottom: 36,
  width: 40,
  height: 16,
  x: 50,
  y: 20,
};

function pressShift(target = document) {
  target.dispatchEvent(new KeyboardEvent("keydown", SHIFT_DOWN));
  target.dispatchEvent(new KeyboardEvent("keyup", SHIFT_UP));
}

function movePointer(x, y) {
  document.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y, bubbles: true }));
}

function setupTextLayer(text) {
  const layer = document.createElement("div");
  layer.className = "textLayer";
  const span = document.createElement("span");
  const node = document.createTextNode(text);
  span.append(node);
  layer.append(span);
  document.body.append(layer);
  return { layer, span, node };
}

function stubRangeRect(rect) {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [rect],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => rect,
  });
}

function mockCaret(node, offset, rect = RECT) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset);
  document.caretRangeFromPoint = vi.fn(() => range);
  document.elementFromPoint = vi.fn(() => node.parentElement);
  stubRangeRect(rect);
}

describe("initDictionaryShortcut", () => {
  const controller = {
    lookupPopup: vi.fn(),
    open: vi.fn(),
  };

  beforeAll(() => {
    initDictionaryShortcut(controller);
  });

  beforeEach(() => {
    delete controller.resolveLookup;
    controller.lookupPopup.mockReset();
    controller.open.mockReset();
    localStorage.clear();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    clearDictionaryHighlight();
    vi.restoreAllMocks();
    delete document.caretRangeFromPoint;
    delete document.elementFromPoint;
    delete Range.prototype.getClientRects;
    delete Range.prototype.getBoundingClientRect;
    document.body.innerHTML = "";
  });

  it("pulsa la acción de diccionario del popup de selección si está visible", () => {
    const popup = document.createElement("div");
    popup.className = "kreader-selection-popup kreader-selection-popup--visible";
    const button = document.createElement("button");
    button.dataset.action = "dictionary";
    const action = vi.fn();
    button.addEventListener("click", action);
    popup.append(button);
    document.body.append(popup);

    pressShift();

    expect(action).toHaveBeenCalledTimes(1);
    expect(controller.lookupPopup).not.toHaveBeenCalled();
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("consulta la selección actual si el popup no está visible", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "  palabra  ",
    });

    pressShift();

    expect(controller.lookupPopup).toHaveBeenCalledWith("palabra");
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("consulta la palabra bajo el puntero sin selección", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    const { node } = setupTextLayer("palabra casa perro");
    mockCaret(node, 10);
    movePointer(60, 28);

    pressShift();

    expect(controller.lookupPopup).toHaveBeenCalledWith("casa", {
      anchorRect: expect.objectContaining({
        left: RECT.left,
        top: RECT.top,
        width: RECT.width,
        height: RECT.height,
      }),
    });
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("consulta la palabra bajo el puntero dentro del iframe EPUB", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const doc = iframe.contentDocument;
    const p = doc.createElement("p");
    const node = doc.createTextNode("palabra casa perro");
    p.append(node);
    doc.body.append(p);
    const range = doc.createRange();
    range.setStart(node, 10);
    range.setEnd(node, 10);
    doc.caretRangeFromPoint = vi.fn(() => range);
    doc.elementFromPoint = vi.fn(() => p);
    const iframeRange = iframe.contentWindow.Range.prototype;
    Object.defineProperty(iframeRange, "getClientRects", {
      configurable: true,
      value: () => [RECT],
    });
    Object.defineProperty(iframeRange, "getBoundingClientRect", {
      configurable: true,
      value: () => RECT,
    });
    attachShortcutDocument(doc);
    doc.dispatchEvent(new MouseEvent("pointermove", { clientX: 60, clientY: 28, bubbles: true }));

    pressShift(doc);

    expect(controller.lookupPopup).toHaveBeenCalledWith("casa", {
      anchorRect: expect.objectContaining({
        left: RECT.left,
        top: RECT.top,
        width: RECT.width,
        height: RECT.height,
      }),
    });
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("resalta la palabra bajo el puntero mientras se consulta", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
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
      const { node } = setupTextLayer("palabra casa perro");
      mockCaret(node, 10);
      movePointer(60, 28);

      pressShift();

      const highlight = registry.get(DICTIONARY_HIGHLIGHT_NAME);
      expect(highlight).toBeDefined();
      expect(highlight.ranges[0].toString()).toBe("casa");
      expect(controller.lookupPopup).toHaveBeenCalledWith("casa", expect.any(Object));
    } finally {
      clearDictionaryHighlight();
      Object.defineProperty(window, "CSS", { configurable: true, value: previousCss });
      window.Highlight = previousHighlight;
    }
  });

  it("no resalta toda la frase antes de resolver el término japonés", async () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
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
    let resolveLookup;
    try {
      const { node } = setupTextLayer("の仕事が休みでも");
      mockCaret(node, 1);
      movePointer(60, 28);
      controller.resolveLookup = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveLookup = resolve;
          }),
      );

      pressShift();

      expect(registry.has(DICTIONARY_HIGHLIGHT_NAME)).toBe(false);
      await vi.waitFor(() => expect(resolveLookup).toBeTypeOf("function"));
      resolveLookup({ matchedLength: 2 });

      await vi.waitFor(() => {
        expect(registry.get(DICTIONARY_HIGHLIGHT_NAME)?.ranges[0].toString()).toBe("仕事");
      });
    } finally {
      clearDictionaryHighlight();
      Object.defineProperty(window, "CSS", { configurable: true, value: previousCss });
      window.Highlight = previousHighlight;
    }
  });

  it("recorta también el resaltado al término resuelto en japonés", async () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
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
      const { node } = setupTextLayer("の仕事が休みでも");
      mockCaret(node, 1);
      movePointer(60, 28);
      controller.resolveLookup = vi.fn(async () => ({ matchedLength: 2 }));

      pressShift();

      await vi.waitFor(() => {
        expect(registry.get(DICTIONARY_HIGHLIGHT_NAME)?.ranges[0].toString()).toBe("仕事");
      });
    } finally {
      clearDictionaryHighlight();
      Object.defineProperty(window, "CSS", { configurable: true, value: previousCss });
      window.Highlight = previousHighlight;
    }
  });

  it("conserva apóstrofes internos y signos alrededor de la palabra", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    const { node } = setupTextLayer("¿don't?");
    mockCaret(node, 4);
    movePointer(60, 28);

    pressShift();

    expect(controller.lookupPopup).toHaveBeenCalledWith("don't", expect.any(Object));
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("consulta japonés sin espacios desde el puntero y recorta al término resuelto", async () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    const { node } = setupTextLayer("の仕事が休みでも");
    mockCaret(node, 1);
    movePointer(60, 28);
    controller.resolveLookup = vi.fn(async () => ({ matchedLength: 2 }));

    pressShift();

    await vi.waitFor(() => {
      expect(controller.lookupPopup).toHaveBeenCalledWith("仕事", {
        anchorRect: expect.objectContaining({
          left: RECT.left,
          top: RECT.top,
          width: RECT.width,
          height: RECT.height,
        }),
      });
    });
    expect(controller.resolveLookup).toHaveBeenCalledWith("仕事が休みでも");
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("no abre el panel si no hay selección ni palabra bajo el puntero", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    document.caretRangeFromPoint = vi.fn(() => null);
    movePointer(10, 10);

    pressShift();

    expect(controller.lookupPopup).not.toHaveBeenCalled();
    expect(controller.open).not.toHaveBeenCalled();
  });

  it("acepta el atajo guardado aunque cambie mayúsculas/minúsculas", () => {
    localStorage.setItem(
      "kreader:app-settings-v1",
      JSON.stringify({ dictionaryShortcut: "shift" }),
    );
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "casa",
    });

    pressShift();

    expect(controller.lookupPopup).toHaveBeenCalledWith("casa");
  });

  it("funciona aunque el teclado repita el keydown del modificador", () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "libro",
    });
    document.dispatchEvent(new KeyboardEvent("keydown", SHIFT_DOWN));
    document.dispatchEvent(new KeyboardEvent("keydown", { ...SHIFT_DOWN, repeat: true }));
    document.dispatchEvent(new KeyboardEvent("keyup", SHIFT_UP));

    expect(controller.lookupPopup).toHaveBeenCalledWith("libro");
  });

  it("guarda en vocabulario la palabra revisada con el atajo sobre una selección", async () => {
    controller.lookupPopup.mockResolvedValueOnce({
      query: "casa",
      matchedQuery: "casa",
      results: [{ term: "casa" }],
    });
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "casa",
    });

    pressShift();

    await vi.waitFor(() => {
      expect(loadWords().map((item) => item.word)).toEqual(["casa"]);
    });
  });

  it("guarda el término resuelto al revisar con Shift y el puntero", async () => {
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: true,
      toString: () => "",
    });
    const { node } = setupTextLayer("の仕事が休みでも");
    mockCaret(node, 1);
    movePointer(60, 28);
    controller.resolveLookup = vi.fn(async () => ({ matchedLength: 2 }));
    controller.lookupPopup.mockResolvedValueOnce({
      query: "仕事が休みでも",
      matchedQuery: "仕事",
      results: [{ term: "仕事" }],
    });

    pressShift();

    await vi.waitFor(() => {
      expect(loadWords().map((item) => item.word)).toEqual(["仕事"]);
    });
  });

  it("no guarda palabras si el vocabulario está desactivado o no hay resultados", async () => {
    localStorage.setItem("kreader:app-settings-v1", JSON.stringify({ vocabularyEnabled: false }));
    controller.lookupPopup.mockResolvedValue({
      query: "casa",
      matchedQuery: "casa",
      results: [{ term: "casa" }],
    });
    vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "casa",
    });

    pressShift();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loadWords()).toEqual([]);

    localStorage.removeItem("kreader:app-settings-v1");
    controller.lookupPopup.mockResolvedValue({
      query: "casa",
      results: [],
      kanji: [],
    });
    pressShift();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loadWords()).toEqual([]);
  });
});
