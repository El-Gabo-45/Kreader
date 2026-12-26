import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  createEpubPreviewMarkup,
  initSidebarMenu,
} from "../../../features/navigation/sidebarMenu.js";

function setupDom() {
  document.body.innerHTML = `
    <div class="toolbar__button-wrapper toolbar__button-wrapper--navigation">
      <button
        class="toolbar__button toolbar__button--sidebar"
        aria-label="Navigation menu"
        aria-expanded="false"
        aria-controls="navigation-popup"
      ></button>
      <div class="toolbar__popup toolbar__popup--navigation" id="navigation-popup">
        <nav class="toolbar__popup__navigation-menu">
          <button
            class="toolbar__button toolbar__popup__navigation-choice toolbar__button--pages"
            data-view="pages"
            aria-controls="navigation-pages"
          >
            Pages
          </button>
          <button
            class="toolbar__button toolbar__popup__navigation-choice toolbar__button--chapters"
            data-view="chapters"
            aria-controls="navigation-chapters"
          >
            Chapter titles
          </button>
        </nav>
        <section class="toolbar__popup__navigation-submenu toolbar__popup__navigation-submenu--pages" id="navigation-pages" hidden>
          <header>
            <button class="toolbar__popup__navigation-back">Back</button>
            <span class="toolbar__popup__navigation-title">Pages</span>
            <span class="toolbar__popup__navigation-count"></span>
          </header>
          <div class="toolbar__popup__pages-grid" role="list"></div>
        </section>
        <section class="toolbar__popup__navigation-submenu toolbar__popup__navigation-submenu--chapters" id="navigation-chapters" hidden>
          <header>
            <button class="toolbar__popup__navigation-back">Back</button>
            <span class="toolbar__popup__navigation-title">Chapter titles</span>
            <span class="toolbar__popup__navigation-count"></span>
          </header>
          <div class="toolbar__popup__chapters-list" role="list"></div>
        </section>
      </div>
    </div>
  `;
  return {
    button: document.querySelector(".toolbar__button--sidebar"),
    popup: document.querySelector(".toolbar__popup--navigation"),
    menu: document.querySelector(".toolbar__popup__navigation-menu"),
    pagesChoice: document.querySelector(".toolbar__button--pages"),
    chaptersChoice: document.querySelector(".toolbar__button--chapters"),
    pagesView: document.querySelector(".toolbar__popup__navigation-submenu--pages"),
    chaptersView: document.querySelector(".toolbar__popup__navigation-submenu--chapters"),
    pagesGrid: document.querySelector(".toolbar__popup__pages-grid"),
    chaptersList: document.querySelector(".toolbar__popup__chapters-list"),
    pagesCount: document.querySelector(
      ".toolbar__popup__navigation-submenu--pages .toolbar__popup__navigation-count",
    ),
    chaptersCount: document.querySelector(
      ".toolbar__popup__navigation-submenu--chapters .toolbar__popup__navigation-count",
    ),
    backButtons: Array.from(document.querySelectorAll(".toolbar__popup__navigation-back")),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("sidebarMenu", () => {
  let dom;
  let menu;

  beforeEach(() => {
    document.body.innerHTML = "";
    dom = setupDom();
  });

  afterEach(() => {
    menu?.destroy?.();
    menu = null;
    document.body.innerHTML = "";
  });

  it("abre/cierra el menú desde el botón lateral y expone aria-expanded", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 3 } });

    dom.button.click();
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(true);
    expect(dom.button.getAttribute("aria-expanded")).toBe("true");

    dom.button.click();
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);
    expect(dom.button.getAttribute("aria-expanded")).toBe("false");
  });

  it("cierra el menú al hacer clic fuera o pulsar Escape", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 3 } });

    dom.button.click();
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);

    dom.button.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);
  });

  it("el submenú Pages lista las páginas y navega al pulsar una", () => {
    const pageController = { setPage: vi.fn() };
    menu = initSidebarMenu({
      pdf: { type: "pdf", totalPages: 5, getCurrentPage: () => 2 },
      pageController,
    });

    dom.button.click();
    dom.pagesChoice.click();

    expect(dom.menu.hidden).toBe(true);
    expect(dom.pagesView.hidden).toBe(false);
    expect(dom.chaptersView.hidden).toBe(true);
    expect(dom.pagesCount.textContent).toBe("5 páginas");

    const items = dom.pagesGrid.querySelectorAll(".toolbar__popup__page-item");
    expect(items).toHaveLength(5);
    expect(items[1].classList.contains("toolbar__popup__page-item--active")).toBe(true);
    expect(items[1].getAttribute("aria-current")).toBe("page");

    items[3].click();
    expect(pageController.setPage).toHaveBeenCalledWith(4);
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);
  });

  it("el botón atrás vuelve al menú principal", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 4 } });
    dom.button.click();
    dom.pagesChoice.click();

    dom.backButtons[0].click();
    expect(dom.menu.hidden).toBe(false);
    expect(dom.pagesView.hidden).toBe(true);
    expect(dom.pagesChoice.getAttribute("aria-expanded")).toBe("false");
  });

  it("actualiza la página activa al recibir kreader:page-sync", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 4, getCurrentPage: () => 1 } });
    dom.button.click();
    dom.pagesChoice.click();

    document.dispatchEvent(new CustomEvent("kreader:page-sync", { detail: { page: 3, total: 4 } }));

    const items = dom.pagesGrid.querySelectorAll(".toolbar__popup__page-item");
    expect(items[2].classList.contains("toolbar__popup__page-item--active")).toBe(true);
    expect(items[0].classList.contains("toolbar__popup__page-item--active")).toBe(false);
  });

  it("muestra los títulos de capítulos de un EPUB y navega con goTo", async () => {
    const pdf = {
      type: "epub",
      totalPages: 3,
      getBook: () => ({
        toc: [
          { label: "Capítulo 1", href: "c1.xhtml" },
          {
            label: "Capítulo 2",
            href: "c2.xhtml",
            subitems: [{ label: "Sección 2.1", href: "c2.xhtml#s1" }],
          },
        ],
      }),
      goTo: vi.fn(async () => ({})),
    };
    menu = initSidebarMenu({ pdf });

    dom.button.click();
    dom.chaptersChoice.click();
    await flush();

    expect(dom.chaptersView.hidden).toBe(false);
    expect(dom.chaptersCount.textContent).toBe("3 capítulos");
    const items = Array.from(dom.chaptersList.querySelectorAll(".toolbar__popup__chapter-item"));
    expect(items.map((item) => item.textContent)).toEqual([
      "Capítulo 1",
      "Capítulo 2",
      "Sección 2.1",
    ]);
    expect(items[2].style.getPropertyValue("--depth")).toBe("1");

    items[2].click();
    expect(pdf.goTo).toHaveBeenCalledWith("c2.xhtml#s1");
    expect(dom.popup.classList.contains("toolbar__popup--visible")).toBe(false);
  });

  it("resuelve el outline de un PDF y navega a la página del capítulo", async () => {
    const outline = [
      {
        title: "Introducción",
        dest: "intro",
        items: [{ title: "Detalles", dest: [{ num: 2 }], items: [] }],
      },
    ];
    const doc = {
      getOutline: vi.fn(async () => outline),
      getDestination: vi.fn(async (name) =>
        name === "intro" ? [{ num: 0 }, { name: "Fit" }] : null,
      ),
      getPageIndex: vi.fn(async (ref) => ref.num),
    };
    const pageController = { setPage: vi.fn() };
    menu = initSidebarMenu({
      pdf: { type: "pdf", totalPages: 6, getPdfDoc: () => doc },
      pageController,
    });

    dom.button.click();
    dom.chaptersChoice.click();
    await flush();

    const items = Array.from(dom.chaptersList.querySelectorAll(".toolbar__popup__chapter-item"));
    expect(items).toHaveLength(2);
    expect(items[0].querySelector(".toolbar__popup__chapter-label")?.textContent).toBe(
      "Introducción",
    );
    expect(items[0].querySelector(".toolbar__popup__chapter-meta")?.textContent).toBe("Página 1");
    expect(items[1].querySelector(".toolbar__popup__chapter-label")?.textContent).toBe("Detalles");
    expect(items[1].querySelector(".toolbar__popup__chapter-meta")?.textContent).toBe("Página 3");

    items[1].click();
    expect(pageController.setPage).toHaveBeenCalledWith(3);
  });

  it("muestra vistas previas de las secciones de un EPUB y las libera al cerrar", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    const originalFetch = globalThis.fetch;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    globalThis.fetch = vi.fn(async () => ({ ok: false, text: async () => "" }));

    try {
      const sections = [
        { load: vi.fn(async () => "about:blank"), unload: vi.fn() },
        { load: vi.fn(async () => "about:blank"), unload: vi.fn() },
      ];
      const view = {
        book: { sections },
        getProgressOf: (index) => ({ tocItem: { label: `Capítulo ${index + 1}` } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 2,
        getCurrentPage: () => 1,
        getView: () => view,
      };
      menu = initSidebarMenu({ pdf });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      await flush();

      expect(sections[0].load).toHaveBeenCalledTimes(1);
      expect(sections[1].load).toHaveBeenCalledTimes(1);
      const frames = dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame");
      expect(frames).toHaveLength(2);
      expect(frames[0].getAttribute("sandbox")).toBe("allow-same-origin");

      dom.button.click();
      expect(sections[0].unload).toHaveBeenCalledTimes(1);
      expect(sections[1].unload).toHaveBeenCalledTimes(1);
      expect(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame")).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("mapea las páginas reales del EPUB a su sección para etiquetas y navegación", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    try {
      const sections = [
        { load: vi.fn(async () => null), unload: vi.fn() },
        { load: vi.fn(async () => null), unload: vi.fn() },
      ];
      const view = {
        book: { sections },
        getProgressOf: (index) => ({ tocItem: { label: `Capítulo ${index + 1}` } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 5,
        getCurrentPage: () => 1,
        getView: () => view,
        getPageLocation: (page) =>
          page <= 3 ? { section: 0, localPage: page } : { section: 1, localPage: page - 3 },
      };
      const pageController = { setPage: vi.fn() };
      menu = initSidebarMenu({ pdf, pageController });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      await flush();

      const items = Array.from(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-item"));
      expect(items).toHaveLength(5);
      expect(items[0].getAttribute("aria-label")).toBe("Página 1: Capítulo 1");
      expect(items[2].getAttribute("aria-label")).toBe("Página 3: Capítulo 1");
      expect(items[3].getAttribute("aria-label")).toBe("Página 4: Capítulo 2");
      expect(items[4].getAttribute("aria-label")).toBe("Página 5: Capítulo 2");
      expect(sections[0].load).toHaveBeenCalled();
      expect(sections[1].load).toHaveBeenCalled();

      items[4].click();
      expect(pageController.setPage).toHaveBeenCalledWith(5);
    } finally {
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("comparte la carga y el HTML de cada sección entre sus páginas y libera una sola vez", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () =>
        `<html><head><link rel="stylesheet" href="blob:css"/></head><body><section><h1>Capítulo 1</h1><img src="blob:img" alt=""/><p>${"Texto de prueba ".repeat(400)}</p></section></body></html>`,
    }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      const sections = [
        { load: vi.fn(async () => "blob:sec-1"), unload: vi.fn() },
        { load: vi.fn(async () => "blob:sec-2"), unload: vi.fn() },
      ];
      const view = {
        book: { sections },
        getProgressOf: (index) => ({ tocItem: { label: `Capítulo ${index + 1}` } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 5,
        getCurrentPage: () => 1,
        getView: () => view,
        getPageLocation: (page) =>
          page <= 3 ? { section: 0, localPage: page } : { section: 1, localPage: page - 3 },
      };
      menu = initSidebarMenu({ pdf });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      await flush();

      expect(sections[0].load).toHaveBeenCalledTimes(1);
      expect(sections[1].load).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const frames = Array.from(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame"));
      expect(frames).toHaveLength(5);
      expect(frames[0].getAttribute("sandbox")).toBe("allow-same-origin");
      expect(frames[0].hasAttribute("src")).toBe(false);

      const previewDoc = frames[0].contentDocument;
      expect(previewDoc?.querySelector('link[href="blob:css"]')).not.toBeNull();
      expect(previewDoc?.querySelector('img[src="blob:img"]')).not.toBeNull();
      expect(previewDoc?.body?.textContent?.length).toBeLessThanOrEqual(2400);

      dom.button.click();
      expect(sections[0].unload).toHaveBeenCalledTimes(1);
      expect(sections[1].unload).toHaveBeenCalledTimes(1);
      expect(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame")).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("libera una sección si el menú se cierra antes de que termine de cargar", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    let resolveLoad;
    const loadPromise = new Promise((resolve) => {
      resolveLoad = resolve;
    });

    try {
      const sections = [{ load: vi.fn(() => loadPromise), unload: vi.fn() }];
      const view = {
        book: { sections },
        getProgressOf: () => ({ tocItem: { label: "Capítulo 1" } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 1,
        getCurrentPage: () => 1,
        getView: () => view,
        getPageLocation: () => ({ section: 0, localPage: 1 }),
      };
      menu = initSidebarMenu({ pdf });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      expect(sections[0].load).toHaveBeenCalledTimes(1);

      dom.button.click();
      resolveLoad("blob:sec-1");
      await flush();
      await flush();

      expect(sections[0].unload).toHaveBeenCalledTimes(1);
      expect(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame")).toHaveLength(0);
    } finally {
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("reutiliza una carga pendiente si el submenú se reabre antes de que termine", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    let resolveLoad;
    const loadPromise = new Promise((resolve) => {
      resolveLoad = resolve;
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => "<html><body><p>Capítulo 1</p></body></html>",
    }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      const sections = [{ load: vi.fn(() => loadPromise), unload: vi.fn() }];
      const view = {
        book: { sections },
        getProgressOf: () => ({ tocItem: { label: "Capítulo 1" } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 1,
        getCurrentPage: () => 1,
        getView: () => view,
        getPageLocation: () => ({ section: 0, localPage: 1 }),
      };
      menu = initSidebarMenu({ pdf });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      expect(sections[0].load).toHaveBeenCalledTimes(1);

      dom.button.click();
      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      expect(sections[0].load).toHaveBeenCalledTimes(1);

      resolveLoad("blob:sec-1");
      await flush();
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const frames = dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame");
      expect(frames).toHaveLength(1);
      expect(frames[0].contentDocument?.body?.textContent).toContain("Capítulo 1");

      dom.button.click();
      expect(sections[0].unload).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("reintenta cargar una sección si falla y otra apertura la vuelve a pedir", async () => {
    const originalObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class ImmediateIntersectionObserver {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, target }]);
      }
      unobserve() {}
      disconnect() {}
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => "<html><body><p>Capítulo 1</p></body></html>",
    }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      const load = vi
        .fn()
        .mockRejectedValueOnce(new Error("fallo"))
        .mockResolvedValueOnce("blob:sec-1");
      const sections = [{ load, unload: vi.fn() }];
      const view = {
        book: { sections },
        getProgressOf: () => ({ tocItem: { label: "Capítulo 1" } }),
      };
      const pdf = {
        type: "epub",
        totalPages: 1,
        getCurrentPage: () => 1,
        getView: () => view,
        getPageLocation: () => ({ section: 0, localPage: 1 }),
      };
      menu = initSidebarMenu({ pdf });

      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      await flush();
      expect(load).toHaveBeenCalledTimes(1);
      expect(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame")).toHaveLength(0);

      dom.button.click();
      dom.button.click();
      dom.pagesChoice.click();
      await flush();
      await flush();
      expect(load).toHaveBeenCalledTimes(2);
      expect(dom.pagesGrid.querySelectorAll(".toolbar__popup__page-frame")).toHaveLength(1);

      dom.button.click();
      expect(sections[0].unload).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      globalThis.IntersectionObserver = originalObserver;
    }
  });

  it("recorta el HTML de la vista previa también dentro de contenedores anidados", () => {
    const html = `<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="stylesheet" href="blob:css"/></head><body><section epub:type="chapter"><h1>Capítulo</h1><img src="blob:img" alt=""/><p>${"palabra ".repeat(500)}</p><p>Texto que no debe aparecer</p></section></body></html>`;
    const markup = createEpubPreviewMarkup(html);
    const doc = new DOMParser().parseFromString(markup, "text/html");

    expect(doc.querySelector('link[href="blob:css"]')).not.toBeNull();
    expect(doc.querySelector('img[src="blob:img"]')).not.toBeNull();
    expect(doc.body.textContent.length).toBeLessThanOrEqual(2400);
    expect(doc.body.textContent).not.toContain("Texto que no debe aparecer");
  });

  it("elimina handlers, protocolos ejecutables y contenido activo de las miniaturas EPUB", () => {
    const html = `
      <html>
        <head>
          <script>window.previewPwned = true</script>
          <base href="https://attacker.invalid/">
          <link rel="stylesheet" href="https://attacker.invalid/theme.css">
        </head>
        <body>
          <img src="blob:cover" onerror="alert(1)" style="background:url(https://attacker.invalid/x)">
          <a href="javascript:alert(1)" onclick="alert(2)">malicioso</a>
          <iframe srcdoc="<script>alert(3)</script>"></iframe>
          <svg><foreignObject><img src="x" onerror="alert(4)"></foreignObject></svg>
        </body>
      </html>`;
    const markup = createEpubPreviewMarkup(html);
    const doc = new DOMParser().parseFromString(markup, "text/html");

    expect(markup).not.toContain("window.previewPwned");
    expect(markup).not.toContain("attacker.invalid");
    expect(markup).not.toContain("javascript:");
    expect(markup).not.toContain("onerror");
    expect(markup).not.toContain("onclick");
    expect(doc.querySelector("script, base, iframe, svg, foreignObject")).toBeNull();
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("blob:cover");
    expect(doc.querySelector("img")?.hasAttribute("onerror")).toBe(false);
    expect(doc.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(doc.head.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
  });

  it("muestra un estado vacío si no hay títulos de capítulos", async () => {
    const doc = { getOutline: vi.fn(async () => []) };
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 2, getPdfDoc: () => doc } });

    dom.button.click();
    dom.chaptersChoice.click();
    await flush();

    expect(dom.chaptersList.textContent).toContain("No se encontraron títulos de capítulos.");
  });

  it("usa flechas para recorrer el menú y llevar el foco al submenú", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 3, getCurrentPage: () => 2 } });
    dom.button.click();
    expect(document.activeElement).toBe(dom.pagesChoice);

    dom.button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(dom.chaptersChoice);

    dom.pagesChoice.click();
    expect(document.activeElement).toBe(
      dom.pagesGrid.querySelector(".toolbar__popup__page-item--active"),
    );
  });

  it("usa next/prev de página con el teclado de flechas dentro del menú", () => {
    menu = initSidebarMenu({ pdf: { type: "pdf", totalPages: 3 } });
    dom.button.click();

    const first = dom.pagesChoice;
    first.focus();
    dom.popup.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(dom.chaptersChoice);
  });
});
