import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  drawHighlight,
  drawUnderline,
  setupEpubAnnotations,
} from "../../../features/epub/epubAnnotations.js";
import { destroySelectionPopup } from "../../../features/annotations/selectionPopup.js";
import { viewerState } from "../../../shared/state/viewerState.js";

function makeRange() {
  return {
    collapsed: false,
    toString: () => "texto seleccionado",
    getClientRects: () => [
      { left: 10, top: 20, width: 80, height: 12 },
      { left: 100, top: 20, width: 40, height: 12 },
    ],
  };
}

function createFixture({
  fixed = false,
  initialAnnotations = [],
  onChange = null,
  onDictionaryLookup = null,
  onSpeakSelection = null,
} = {}) {
  const view = document.createElement("div");
  const renderer = document.createElement("div");
  const doc = document.implementation.createHTMLDocument("book");
  const range = makeRange();
  let currentSelection = null;
  const cfi = "epubcfi(/6/2!/4/2,/1:0,/1:4)";

  const fakeSelection = {
    get isCollapsed() {
      return !currentSelection;
    },
    get rangeCount() {
      return currentSelection ? 1 : 0;
    },
    getRangeAt: () => currentSelection,
    removeAllRanges: vi.fn(),
  };

  Object.defineProperty(doc, "getSelection", {
    configurable: true,
    value: () => fakeSelection,
  });
  view.isFixedLayout = fixed;
  view.renderer = renderer;
  view.getCFI = vi.fn(() => cfi);
  view.addAnnotation = vi.fn(() => Promise.resolve());
  view.deleteAnnotation = vi.fn(() => Promise.resolve());
  view.goTo = vi.fn(async () => {});
  view.getProgressOf = vi.fn(() => ({ tocItem: { label: "Capítulo 1" } }));
  view.resolveNavigation = vi.fn(() => ({
    index: 0,
    anchor: () => range,
  }));
  view.getContents = () => [{ index: 0, doc }];
  renderer.getContents = () => [{ index: 0, doc }];

  const manager = setupEpubAnnotations({
    view,
    initialAnnotations,
    onChange,
    onDictionaryLookup,
    onSpeakSelection,
  });
  renderer.dispatchEvent(new CustomEvent("load", { detail: { doc, index: 0 } }));

  return {
    view,
    renderer,
    doc,
    range,
    cfi,
    manager,
    select() {
      currentSelection = range;
    },
    clearSelection() {
      currentSelection = null;
    },
    selection: fakeSelection,
  };
}

describe("epubAnnotations", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    viewerState.tool = null;
    destroySelectionPopup();
  });

  afterEach(() => {
    destroySelectionPopup();
    document.body.innerHTML = "";
    viewerState.tool = null;
  });

  it("dibuja resaltado y subrayado como SVG", () => {
    const highlight = drawHighlight([{ left: 5, top: 10, width: 50, height: 20 }], {
      color: "#ffff00",
      thickness: 10,
    });
    expect(highlight.tagName.toLowerCase()).toBe("g");
    expect(highlight.style.opacity).toBe("0.45");
    expect(highlight.style.mixBlendMode).toBe("");
    expect(highlight.querySelectorAll("rect")).toHaveLength(1);
    expect(highlight.querySelector("rect").getAttribute("fill")).toBe("#ffff00");

    const underline = drawUnderline([{ left: 5, top: 10, width: 50, height: 20 }], {
      color: "#ff0000",
      thickness: 3,
    });
    const rect = underline.querySelector("rect");
    expect(rect.getAttribute("fill")).toBe("#ff0000");
    expect(rect.getAttribute("height")).toBe("3");
  });

  it("crea una anotación al seleccionar texto con la herramienta activa", () => {
    const fixture = createFixture();
    viewerState.tool = "highlight";

    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    expect(fixture.view.getCFI).toHaveBeenCalledWith(0, fixture.range);
    expect(fixture.view.addAnnotation).toHaveBeenCalledWith({
      value: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
    });
    expect(fixture.selection.removeAllRanges).toHaveBeenCalled();
    expect(fixture.manager.annotations.size).toBe(1);
  });

  it("no crea anotaciones sin herramienta activa", () => {
    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));
    expect(fixture.view.addAnnotation).not.toHaveBeenCalled();
  });

  it("muestra el popup de selección y aplica resaltado con color en EPUB", () => {
    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup).not.toBeNull();
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);
    expect(popup.dataset.placement).toBe("top");

    popup.querySelector('[data-action="highlight"]').click();
    popup.querySelector('.kreader-selection-popup__swatch[data-color="#AFE354"]').click();

    expect(fixture.view.addAnnotation).toHaveBeenCalledWith({ value: fixture.cfi });
    expect(fixture.manager.getAnnotations()).toEqual([
      expect.objectContaining({
        tool: "highlight",
        color: "#AFE354",
        cfi: fixture.cfi,
        excerpt: "texto seleccionado",
        chapter: "Capítulo 1",
      }),
    ]);
    expect(fixture.selection.removeAllRanges).toHaveBeenCalled();
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("aplica subrayado con el color elegido desde el popup de EPUB", () => {
    const fixture = createFixture({ fixed: true });
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    popup.querySelector('[data-action="underline"]').click();
    popup.querySelector('.kreader-selection-popup__swatch[data-color="#FFEE8C"]').click();

    expect(fixture.manager.getAnnotations()).toEqual([
      expect.objectContaining({
        tool: "underline",
        color: "#FFEE8C",
        cfi: fixture.cfi,
      }),
    ]);
    const overlay = fixture.doc.getElementById("kreader-epub-annotations");
    expect(overlay?.children.length).toBe(2);
  });

  it("ofrece Definir en el popup de EPUB y envía el texto al diccionario", () => {
    const onDictionaryLookup = vi.fn();
    const fixture = createFixture({ onDictionaryLookup });
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    const action = popup.querySelector('[data-action="dictionary"]');
    expect(action.hidden).toBe(false);
    action.click();
    expect(onDictionaryLookup).toHaveBeenCalledWith("texto seleccionado", {
      left: 10,
      top: 20,
      width: 130,
      height: 12,
      right: 140,
      bottom: 32,
    });
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("ofrece Escuchar en el popup de EPUB y envía el texto al lector", () => {
    const onSpeakSelection = vi.fn();
    const fixture = createFixture({ onSpeakSelection });
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    const action = popup.querySelector('[data-action="speak"]');
    expect(action.hidden).toBe(false);
    action.click();
    expect(onSpeakSelection).toHaveBeenCalledWith("texto seleccionado");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("actualiza el popup al cambiar la selección y lo oculta al colapsarla", () => {
    vi.useFakeTimers();
    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new Event("selectionchange"));
    vi.advanceTimersByTime(150);
    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);

    fixture.clearSelection();
    fixture.doc.dispatchEvent(new Event("selectionchange"));
    vi.advanceTimersByTime(150);
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
    vi.useRealTimers();
  });

  it("pinta la anotación cuando foliate emite draw-annotation", () => {
    const fixture = createFixture();
    viewerState.tool = "underline";
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const draw = vi.fn();
    fixture.view.dispatchEvent(
      new CustomEvent("draw-annotation", {
        detail: {
          annotation: { value: "epubcfi(/6/2!/4/2,/1:0,/1:4)" },
          draw,
        },
      }),
    );

    expect(draw).toHaveBeenCalledTimes(1);
    const [drawFn] = draw.mock.calls[0];
    const element = drawFn([{ left: 1, top: 2, width: 3, height: 4 }]);
    expect(element.querySelector("rect")).not.toBeNull();
  });

  it("en maquetación fija dibuja una capa dentro del documento", () => {
    const fixture = createFixture({ fixed: true });
    viewerState.tool = "highlight";

    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const overlay = fixture.doc.getElementById("kreader-epub-annotations");
    expect(overlay).not.toBeNull();
    expect(overlay.children.length).toBe(2);
  });

  it("restaura anotaciones iniciales con capítulo y las vuelve a dibujar", () => {
    const fixture = createFixture({
      initialAnnotations: [
        {
          id: "stored-1",
          tool: "highlight",
          color: "#ffff00",
          thickness: 10,
          cfi: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
          index: 0,
          excerpt: "texto guardado",
        },
      ],
    });

    fixture.manager.refresh();

    expect(fixture.view.addAnnotation).toHaveBeenCalledWith({
      value: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
    });
    expect(fixture.manager.getAnnotations()).toEqual([
      expect.objectContaining({
        id: "stored-1",
        excerpt: "texto guardado",
        chapter: "Capítulo 1",
      }),
    ]);
  });

  it("notifica cambios al crear y eliminar anotaciones", async () => {
    const onChange = vi.fn();
    const fixture = createFixture({ onChange });
    viewerState.tool = "underline";
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    expect(onChange).toHaveBeenCalled();
    const stored = fixture.manager.getAnnotations();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ tool: "underline", chapter: "Capítulo 1" });
    expect(typeof stored[0].id).toBe("string");

    const removed = await fixture.manager.removeAnnotation(stored[0].id);
    expect(removed).toBe(1);
    expect(fixture.manager.annotations.size).toBe(0);
    expect(fixture.view.deleteAnnotation).toHaveBeenCalledWith({ value: fixture.cfi });
    expect(fixture.manager.getAnnotations()).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("navega a la anotación con view.goTo", async () => {
    const fixture = createFixture({
      initialAnnotations: [
        {
          id: "nav-1",
          tool: "highlight",
          cfi: "epubcfi(/6/2!/4/2,/1:0,/1:4)",
          index: 0,
        },
      ],
    });

    await expect(fixture.manager.goToAnnotation("nav-1")).resolves.toBe(true);
    expect(fixture.view.goTo).toHaveBeenCalledWith("epubcfi(/6/2!/4/2,/1:0,/1:4)");
    await expect(fixture.manager.goToAnnotation("inexistente")).resolves.toBe(false);
  });

  it("añade y quita anotaciones temporales de búsqueda sin exponerlas como guardadas", () => {
    const onChange = vi.fn();
    const fixture = createFixture({ onChange });
    const searchCfi = "epubcfi(/6/2!/4/2,/1:5,/1:12)";

    const added = fixture.manager.addAnnotations([
      {
        source: "search",
        tool: "highlight",
        color: "#ffee58",
        cfi: searchCfi,
        index: 0,
        excerpt: "coincidencia",
      },
    ]);

    expect(added).toHaveLength(1);
    expect(fixture.view.addAnnotation).toHaveBeenCalledWith({ value: searchCfi });
    expect(fixture.manager.annotations.size).toBe(1);
    expect(fixture.manager.getAnnotations()).toEqual([]);
    expect(onChange).toHaveBeenLastCalledWith([]);

    expect(fixture.manager.removeSearchAnnotations()).toBe(1);
    expect(fixture.view.deleteAnnotation).toHaveBeenCalledWith({ value: searchCfi });
    expect(fixture.manager.annotations.size).toBe(0);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("no pisa una anotación guardada con la misma CFI al añadir coincidencias", () => {
    const cfi = "epubcfi(/6/2!/4/2,/1:0,/1:4)";
    const fixture = createFixture({
      initialAnnotations: [
        {
          id: "saved-1",
          source: "book",
          tool: "underline",
          color: "#000000",
          cfi,
          index: 0,
        },
      ],
    });

    const added = fixture.manager.addAnnotations([
      { source: "search", tool: "highlight", color: "#ffee58", cfi, index: 0 },
    ]);
    expect(added).toEqual([]);
    expect(fixture.manager.annotations.get(cfi)).toMatchObject({
      id: "saved-1",
      source: "book",
      tool: "underline",
    });

    fixture.manager.removeSearchAnnotations();
    expect(fixture.manager.annotations.get(cfi)).toMatchObject({
      id: "saved-1",
      source: "book",
    });
  });

  it("ofrece Buscar en el popup de selección EPUB y rellena el buscador", () => {
    const searchButton = document.createElement("button");
    searchButton.className = "toolbar__button--search";
    const searchPopup = document.createElement("div");
    searchPopup.className = "toolbar__popup toolbar__popup--search";
    const searchInput = document.createElement("input");
    searchInput.className = "toolbar__popup__search-input";
    searchPopup.appendChild(searchInput);
    document.body.append(searchButton, searchPopup);

    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    const searchAction = popup.querySelector('[data-action="search"]');
    expect(searchAction.hidden).toBe(false);
    searchAction.click();

    expect(searchInput.value).toBe("texto seleccionado");
    expect(searchPopup.classList.contains("toolbar__popup--visible")).toBe(true);
  });

  it("oculta el popup y quita listeners al destruir el gestor de EPUB", () => {
    const fixture = createFixture();
    fixture.select();
    fixture.doc.dispatchEvent(new MouseEvent("mouseup"));
    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);

    fixture.manager.destroy();
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
    expect(fixture.view.addAnnotation).not.toHaveBeenCalled();
  });
});
