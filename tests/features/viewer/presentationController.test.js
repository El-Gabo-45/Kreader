import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initPresentation } from "../../../features/viewer/presentationController.js";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("presentationController", () => {
  let controller = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    // Stubs de pdf.js con getPage
    window["pdfjs-dist/build/pdf"] = {
      getDocument: async () => ({
        promise: {
          numPages: 3,
          getPage: async () => ({
            getViewport: () => ({ width: 800, height: 1000 }),
            render: () => ({ promise: Promise.resolve() }),
          }),
        },
      }),
    };
  });

  afterEach(() => {
    controller?.destroy?.();
    controller = null;
    document.body.innerHTML = "";
    document.getElementById("presentation-overlay")?.remove();
    vi.restoreAllMocks();
  });

  it("no falla si no hay botón de presentación", () => {
    const pdf = { getCurrentPage: () => 1 };
    expect(() => initPresentation({ pdf, url: "./x.pdf" })).not.toThrow();
  });

  it("vincula clic del botón en PDF y renderiza la página en el overlay", async () => {
    const button = document.createElement("button");
    button.className = "toolbar__button--presentation";
    const toolbar = document.createElement("nav");
    toolbar.className = "toolbar";
    const viewer = document.createElement("main");
    viewer.className = "pdfviewer";
    const pageInput = document.createElement("input");
    pageInput.className = "toolbar__input--page";
    pageInput.value = "1";
    toolbar.appendChild(button);
    document.body.appendChild(toolbar);
    document.body.appendChild(viewer);
    document.body.appendChild(pageInput);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({});

    const getPage = vi.fn(async () => ({
      getViewport: ({ scale }) => ({ width: 800 * scale, height: 1000 * scale }),
      render: () => ({ promise: Promise.resolve() }),
    }));
    const pdf = {
      type: "pdf",
      totalPages: 3,
      getCurrentPage: () => 1,
      getPdfDoc: () => ({ numPages: 3, getPage }),
    };
    controller = initPresentation({ pdf });

    button.click();
    await flush();

    expect(toolbar.classList.contains("toolbar--hidden")).toBe(true);
    expect(document.getElementById("presentation-overlay").style.display).toBe("flex");
    expect(getPage).toHaveBeenCalledWith(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(getPage).toHaveBeenCalledWith(2);
    expect(pageInput.value).toBe("2");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(toolbar.classList.contains("toolbar--hidden")).toBe(false);
    expect(document.getElementById("presentation-overlay").style.display).toBe("none");
  });


  it("en presentación EPUB RTL invierte las flechas horizontales", async () => {
    document.body.innerHTML = `
      <nav class="toolbar">
        <button class="toolbar__button toolbar__button--presentation"></button>
      </nav>
      <main class="pdfviewer pdfviewer--epub">
        <div id="epub-viewer"></div>
      </main>
    `;
    const button = document.querySelector(".toolbar__button--presentation");
    const pdf = {
      type: "epub",
      totalPages: 3,
      getCurrentPage: vi.fn(() => 1),
      isRtl: () => true,
      next: vi.fn(async () => {}),
      prev: vi.fn(async () => {}),
    };
    controller = initPresentation({ pdf });

    button.click();
    await flush();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await flush();
    expect(pdf.next).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(pdf.prev).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    await flush();
    expect(pdf.next).toHaveBeenCalledTimes(2);
  });

  it("activa presentación en EPUB, oculta la barra y navega con el teclado", async () => {
    document.body.innerHTML = `
      <nav class="toolbar">
        <button class="toolbar__button toolbar__button--presentation"></button>
      </nav>
      <main class="pdfviewer pdfviewer--epub">
        <div id="epub-viewer"></div>
      </main>
      <input class="toolbar__input--page" value="2" />
    `;
    const button = document.querySelector(".toolbar__button--presentation");
    const toolbar = document.querySelector(".toolbar");
    const viewer = document.querySelector(".pdfviewer");
    const pageInput = document.querySelector(".toolbar__input--page");
    const pdf = {
      type: "epub",
      totalPages: 3,
      getCurrentPage: vi.fn(() => 2),
      next: vi.fn(async () => {}),
      prev: vi.fn(async () => {}),
    };
    controller = initPresentation({ pdf });

    button.click();
    await flush();

    expect(toolbar.classList.contains("toolbar--hidden")).toBe(true);
    expect(viewer.classList.contains("pdfviewer--presentation")).toBe(true);
    expect(document.getElementById("presentation-overlay").style.display).toBe("none");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(pdf.next).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await flush();
    expect(pdf.prev).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(toolbar.classList.contains("toolbar--hidden")).toBe(false);
    expect(viewer.classList.contains("pdfviewer--presentation")).toBe(false);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(pdf.next).toHaveBeenCalledTimes(1);
    expect(pageInput.value).toBe("2");
  });
});
