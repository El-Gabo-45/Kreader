import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";

vi.mock("foliate-js/view.js", () => {
  class FakeFoliateView extends HTMLElement {
    constructor() {
      super();
      this.styles = "";
      this.searchCalls = [];
      this.goToCalls = [];
      this.clearSearchCalls = 0;
      this.addAnnotationCalls = [];
      this.deleteAnnotationCalls = [];
      const doc = document.implementation.createHTMLDocument("book");
      this.renderer = {
        pages: 3,
        page: 1,
        getContents: () => [{ index: 0, doc }],
        goTo: async () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        setStyles: (styles) => {
          this.styles = String(styles || "");
        },
      };
    }

    async open() {
      this.book = { sections: [{ size: 100 }] };
    }

    async init() {}

    async close() {}

    resolveNavigation() {
      return { index: 0, anchor: () => null };
    }

    async goTo(target) {
      this.goToCalls.push(target);
      return { index: 0 };
    }

    clearSearch() {
      this.clearSearchCalls += 1;
    }

    async addAnnotation(annotation) {
      this.addAnnotationCalls.push(annotation);
      return { index: 0, label: "" };
    }

    async deleteAnnotation(annotation) {
      this.deleteAnnotationCalls.push(annotation);
      return { index: 0, label: "" };
    }

    search(options) {
      this.searchCalls.push(options);
      const results =
        options.query === "magia"
          ? [
              {
                index: 0,
                subitems: [
                  { cfi: "cfi-1", excerpt: "Magia uno" },
                  { cfi: "cfi-2", excerpt: "Magia dos" },
                ],
              },
            ]
          : [];
      return (async function* generate() {
        for (const result of results) yield result;
        yield "done";
      })();
    }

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

describe("epubRenderer búsqueda", () => {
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

  it("busca coincidencias, navega entre ellas y permite resaltarlas o subrayarlas", async () => {
    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "libro.epub", { type: "application/epub+zip" }),
    });
    const view = container.querySelector("foliate-view");

    const matches = await epub.search("magia");
    expect(view.searchCalls).toHaveLength(1);
    expect(view.searchCalls[0].query).toBe("magia");
    expect(view.searchCalls[0].draw).toEqual(expect.any(Function));
    expect(view.searchCalls[0].drawOptions).toMatchObject({ color: "#ffee58" });
    const drawn = view.searchCalls[0].draw([{ left: 1, top: 2, width: 10, height: 5 }]);
    expect(drawn.getAttribute("data-kreader-search-match")).toBe("true");
    expect(drawn.querySelectorAll("rect")).toHaveLength(1);
    expect(matches).toEqual([
      { cfi: "cfi-1", excerpt: "Magia uno", index: 0 },
      { cfi: "cfi-2", excerpt: "Magia dos", index: 0 },
    ]);
    expect(view.goToCalls).toEqual(["cfi-1"]);
    expect(epub.getSearchState()).toMatchObject({ query: "magia", currentIndex: 0 });

    await expect(epub.searchNext()).resolves.toMatchObject({ cfi: "cfi-2", index: 1 });
    expect(epub.getSearchState().currentIndex).toBe(1);
    await expect(epub.searchNext()).resolves.toMatchObject({ cfi: "cfi-1", index: 0 });
    await expect(epub.searchPrev()).resolves.toMatchObject({ cfi: "cfi-2", index: 1 });

    const applied = epub.highlightSearchMatches({ color: "#ff0000" });
    expect(applied).toEqual({ applied: true, count: 2 });
    expect(view.addAnnotationCalls).toEqual([{ value: "cfi-1" }, { value: "cfi-2" }]);
    expect(epub.getAnnotations()).toEqual([]);
    expect(epub.getSearchState().highlight).toEqual({
      tool: "highlight",
      color: "#ff0000",
      query: "magia",
    });
    expect(view.clearSearchCalls).toBeGreaterThanOrEqual(2);

    const removed = epub.highlightSearchMatches({ color: "#ff0000" });
    expect(removed).toEqual({ applied: false, count: 0 });
    expect(view.deleteAnnotationCalls).toEqual([{ value: "cfi-1" }, { value: "cfi-2" }]);
    expect(epub.getSearchState().highlight).toBe(null);

    const underlined = epub.underlineSearchMatches({ color: "#0000ff" });
    expect(underlined).toEqual({ applied: true, count: 2 });
    expect(epub.getSearchState().highlight).toMatchObject({
      tool: "underline",
      color: "#0000ff",
    });

    expect(epub.clearSearch()).toEqual([]);
    expect(epub.getSearchState()).toMatchObject({
      query: "",
      matches: [],
      currentIndex: -1,
      highlight: null,
    });

    epub.destroy();
  });

  it("limpia la búsqueda al buscar en blanco o al destruir el renderer", async () => {
    const epub = await createEpubRenderer({
      container,
      file: new File(["epub"], "libro.epub", { type: "application/epub+zip" }),
    });
    const view = container.querySelector("foliate-view");
    await epub.search("magia");
    expect(epub.getSearchMatches()).toHaveLength(2);

    await expect(epub.search("   ")).resolves.toEqual([]);
    expect(epub.getSearchMatches()).toEqual([]);
    expect(view.clearSearchCalls).toBeGreaterThanOrEqual(2);

    await epub.search("magia");
    epub.destroy();
    expect(epub.getSearchMatches()).toEqual([]);
  });
});
