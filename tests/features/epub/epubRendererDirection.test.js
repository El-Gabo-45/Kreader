import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  makeBook: vi.fn(async () => ({
    metadata: { language: ["ja"], title: "薬屋のひとりごと ２" },
    sections: [{ size: 100 }, { size: 120 }],
  })),
  loadDoc: null,
}));

vi.mock("foliate-js/view.js", () => {
  class FakeFoliateView extends HTMLElement {
    constructor() {
      super();
      this.styles = "";
      this.renderer = {
        pages: 1,
        page: 1,
        getContents: () => [],
        goTo: async () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        setStyles: (styles) => {
          this.styles = String(styles || "");
        },
      };
      this.listeners = new Map();
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
      super.addEventListener(type, listener);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
      super.removeEventListener(type, listener);
    }

    emit(type, detail) {
      for (const listener of this.listeners.get(type) || []) {
        listener(new CustomEvent(type, { detail }));
      }
    }

    async open(book) {
      this.book = book;
    }

    async init() {
      if (state.loadDoc) this.emit("load", { doc: state.loadDoc, index: 0 });
    }

    async close() {}

    async goTo() {}

    getBoundingClientRect() {
      return { left: 0, top: 0, width: 320, height: 480, right: 320, bottom: 480, x: 0, y: 0 };
    }
  }

  if (!customElements.get("foliate-view")) {
    customElements.define("foliate-view", FakeFoliateView);
  }

  return { makeBook: state.makeBook };
});

import { createEpubRenderer } from "../../../features/epub/epubRenderer.js";

describe("epubRenderer dirección de lectura", () => {
  let container;

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    state.loadDoc = null;
  });

  it("marca como RTL un EPUB japonés y aplica dir rtl al cargar cada documento", async () => {
    const doc = document.implementation.createHTMLDocument("capitulo");
    doc.documentElement.removeAttribute("dir");
    doc.body.removeAttribute("dir");
    state.loadDoc = doc;

    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "kusuriya.epub", { type: "application/epub+zip" }),
    });

    expect(epub.getReadingDirection()).toBe("rtl");
    expect(epub.isRtl()).toBe(true);
    expect(doc.documentElement.getAttribute("dir")).toBe("rtl");
    expect(doc.body.getAttribute("dir")).toBe("rtl");

    epub.destroy();
  });

  it("respeta page-progression-direction ltr aunque el idioma sea japonés", async () => {
    state.makeBook.mockResolvedValueOnce({
      metadata: { language: ["ja"] },
      rendition: { direction: "ltr" },
      sections: [{ size: 100 }],
    });

    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "kusuriya.epub", { type: "application/epub+zip" }),
    });

    expect(epub.getReadingDirection()).toBe("ltr");
    expect(epub.isRtl()).toBe(false);

    epub.destroy();
  });
});
