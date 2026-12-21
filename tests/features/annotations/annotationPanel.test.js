import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initAnnotationPanel } from "../../../features/annotations/annotationPanel.js";

function setupDom() {
  document.body.innerHTML = `
    <button
      class="toolbar__button toolbar__button--annotations"
      aria-expanded="false"
    ></button>
    <div class="toolbar__popup toolbar__popup--annotations toolbar__popup--visible">
      <div class="toolbar__popup__annotations-filters">
        <button class="toolbar__popup__annotations-filter toolbar__popup__annotations-filter--active" data-filter="all" aria-pressed="true">All</button>
        <button class="toolbar__popup__annotations-filter" data-filter="highlight" aria-pressed="false">Highlights</button>
        <button class="toolbar__popup__annotations-filter" data-filter="underline" aria-pressed="false">Underlines</button>
      </div>
      <input class="toolbar__popup__annotations-search" />
      <div class="toolbar__popup__annotations-list" role="list"></div>
      <p class="toolbar__popup__annotations-empty"></p>
    </div>
  `;
  return {
    button: document.querySelector(".toolbar__button--annotations"),
    popup: document.querySelector(".toolbar__popup--annotations"),
    list: document.querySelector(".toolbar__popup__annotations-list"),
    empty: document.querySelector(".toolbar__popup__annotations-empty"),
    search: document.querySelector(".toolbar__popup__annotations-search"),
    filters: Array.from(document.querySelectorAll(".toolbar__popup__annotations-filter")),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("annotationPanel", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("renderiza anotaciones EPUB agrupadas por capítulo y navega al pulsar", async () => {
    const dom = setupDom();
    const annotations = [
      {
        id: "a1",
        tool: "highlight",
        color: "#ffff00",
        cfi: "cfi-1",
        index: 0,
        chapter: "Capítulo 1",
        excerpt: "Primera idea",
      },
      {
        id: "a2",
        tool: "underline",
        color: "#0000ff",
        cfi: "cfi-2",
        index: 1,
        chapter: "Capítulo 2",
        excerpt: "Segunda idea",
      },
    ];
    const pdf = {
      type: "epub",
      getAnnotations: vi.fn(() => annotations),
      goToAnnotation: vi.fn(async () => true),
      deleteAnnotation: vi.fn(async () => 1),
    };

    initAnnotationPanel({ pdf, openPage: vi.fn() });

    expect(dom.empty.hidden).toBe(true);
    expect(
      Array.from(dom.list.querySelectorAll(".annotation-group__title")).map((el) => el.textContent),
    ).toEqual(["Capítulo 1", "Capítulo 2"]);
    expect(dom.list.querySelectorAll(".annotation-item")).toHaveLength(2);

    dom.list.querySelector(".annotation-item__main").click();
    await flush();
    expect(pdf.goToAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a1", cfi: "cfi-1" }),
    );
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);
    expect(dom.button.getAttribute("aria-expanded")).toBe("false");
  });

  it("navega a la página de una anotación PDF", async () => {
    setupDom();
    const openPage = vi.fn();
    const pdf = {
      type: "pdf",
      getAnnotations: () => [
        { id: "p1", source: "selection", tool: "highlight", page: 4, excerpt: "Nota PDF" },
      ],
      goToAnnotation: vi.fn(),
    };
    initAnnotationPanel({ pdf, openPage });

    document.querySelector(".annotation-item__main").click();
    await flush();
    expect(openPage).toHaveBeenCalledWith(4);
  });

  it("filtra por herramienta y por texto de búsqueda", () => {
    const dom = setupDom();
    const pdf = {
      type: "epub",
      getAnnotations: () => [
        { id: "a", tool: "highlight", cfi: "c1", index: 0, chapter: "Uno", excerpt: "alpha" },
        { id: "b", tool: "underline", cfi: "c2", index: 1, chapter: "Dos", excerpt: "beta" },
      ],
      deleteAnnotation: vi.fn(),
    };
    initAnnotationPanel({ pdf });
    expect(dom.list.querySelectorAll(".annotation-item")).toHaveLength(2);

    dom.filters[1].click();
    expect(dom.filters[1].getAttribute("aria-pressed")).toBe("true");
    expect(dom.list.querySelectorAll(".annotation-item")).toHaveLength(1);
    expect(dom.list.querySelector(".annotation-item__text").textContent).toBe("alpha");

    dom.filters[0].click();
    dom.search.value = "beta";
    dom.search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.list.querySelectorAll(".annotation-item")).toHaveLength(1);
    expect(dom.list.querySelector(".annotation-item__text").textContent).toBe("beta");
  });

  it("elimina una anotación y refresca la lista", async () => {
    const dom = setupDom();
    let annotations = [
      {
        id: "a1",
        selectionId: "sel-1",
        source: "selection",
        tool: "highlight",
        page: 1,
        excerpt: "borrar",
      },
    ];
    const pdf = {
      type: "pdf",
      getAnnotations: vi.fn(() => annotations),
      deleteAnnotation: vi.fn(async (target) => {
        annotations = annotations.filter((item) => item.selectionId !== target.selectionId);
        return 1;
      }),
    };
    initAnnotationPanel({ pdf });

    dom.list.querySelector(".annotation-item__delete").click();
    await flush();
    expect(pdf.deleteAnnotation).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
    expect(dom.list.querySelectorAll(".annotation-item")).toHaveLength(0);
    expect(dom.empty.hidden).toBe(false);
  });
});
