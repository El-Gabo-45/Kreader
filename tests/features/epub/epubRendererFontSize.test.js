import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";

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
    }

    async open() {
      this.book = { sections: [{ size: 100 }, { size: 100 }] };
    }

    async init() {}

    async close() {}

    async goTo() {}

    getBoundingClientRect() {
      return { left: 0, top: 0, width: 320, height: 480, right: 320, bottom: 480, x: 0, y: 0 };
    }
  }

  if (!customElements.get("foliate-view")) {
    customElements.define("foliate-view", FakeFoliateView);
  }

  return {};
});

import { createEpubRenderer } from "../../../features/epub/epubRenderer.js";

describe("epubRenderer tamaño de letra", () => {
  let container;

  beforeEach(() => {
    document.body.innerHTML = "";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("aplica el tamaño inicial guardado y lo persiste al hacer zoom", async () => {
    const onFontSizeChange = vi.fn();
    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "libro.epub", { type: "application/epub+zip" }),
      initialFontSize: 140,
      onFontSizeChange,
    });

    expect(epub.getFontSize()).toBe(140);
    expect(epub.view.styles).toContain("font-size: 140%");

    epub.zoomIn();
    expect(epub.getFontSize()).toBe(150);
    expect(epub.view.styles).toContain("font-size: 150%");
    expect(onFontSizeChange).toHaveBeenLastCalledWith(150);

    epub.zoomOut();
    expect(epub.getFontSize()).toBe(140);
    expect(onFontSizeChange).toHaveBeenLastCalledWith(140);

    epub.destroy();
  });

  it("normaliza el tamaño inicial y no notifica cambios de la restauración", async () => {
    const onFontSizeChange = vi.fn();
    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "libro.epub", { type: "application/epub+zip" }),
      initialFontSize: 999,
      onFontSizeChange,
    });

    expect(epub.getFontSize()).toBe(300);
    expect(onFontSizeChange).not.toHaveBeenCalled();

    epub.setFontSize(210);
    expect(epub.getFontSize()).toBe(210);
    expect(onFontSizeChange).not.toHaveBeenCalled();

    epub.setFontSize(10);
    expect(epub.getFontSize()).toBe(50);
    expect(epub.view.styles).toContain("font-size: 50%");

    epub.destroy();
  });
});
