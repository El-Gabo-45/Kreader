import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initSelection } from "../../../features/annotations/selectionController.js";
import { annotations } from "../../../features/annotations/state.js";
import { destroySelectionPopup } from "../../../features/annotations/selectionPopup.js";
import { viewerState } from "../../../shared/state/viewerState.js";

const originalGetSelection = window.getSelection;

describe("selectionController", () => {
  let viewer, textLayer, span, textNode;

  beforeEach(() => {
    document.body.innerHTML = "";
    annotations.length = 0;
    viewerState.tool = null;
    destroySelectionPopup();

    viewer = document.createElement("div");
    viewer.id = "viewer";
    viewer.className = "pdfviewer__container";
    textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    viewer.appendChild(textLayer);
    document.body.appendChild(viewer);

    span = document.createElement("span");
    textNode = document.createTextNode("hola mundo");
    span.appendChild(textNode);
    textLayer.appendChild(span);
  });

  afterEach(() => {
    destroySelectionPopup();
    window.getSelection = originalGetSelection;
    delete Range.prototype.getClientRects;
    document.body.innerHTML = "";
    annotations.length = 0;
    viewerState.tool = null;
  });

  function mockSelection(start, end) {
    const removeAllRanges = vi.fn();
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [{ left: 80, top: 220, width: 120, height: 18 }],
    });
    window.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
      removeAllRanges,
    });
    return removeAllRanges;
  }

  it("no crea anotaciones si no hay tool activo", () => {
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));
    expect(annotations).toHaveLength(0);
  });

  it("getSpanOffsets devuelve null si no hay solapamiento", () => {
    // Probado indirectamente: selección colapsada no crea nada
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    viewerState.tool = "highlight";
    document.dispatchEvent(new MouseEvent("mouseup"));
    expect(annotations).toHaveLength(0);
  });

  it("muestra el popup al seleccionar texto sin herramienta activa", () => {
    mockSelection(0, 4);
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup).not.toBeNull();
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);
    expect(popup.dataset.placement).toBe("top");
    expect(annotations).toHaveLength(0);
  });

  it("ofrece Escuchar en el popup y envía el texto seleccionado al lector", () => {
    mockSelection(0, 4);
    const onSpeakSelection = vi.fn();
    initSelection({
      viewer,
      getCurrentPage: () => 1,
      getCurrentRotation: () => 0,
      onSpeakSelection,
    });
    document.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    const action = popup.querySelector('[data-action="speak"]');
    expect(action.hidden).toBe(false);
    action.click();
    expect(onSpeakSelection).toHaveBeenCalledWith("hola");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
    expect(annotations).toHaveLength(0);
  });

  it("aplica resaltado con el color elegido desde el popup y cierra la selección", () => {
    const removeAllRanges = mockSelection(0, 4);
    initSelection({ viewer, getCurrentPage: () => 3, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    popup.querySelector('[data-action="highlight"]').click();
    popup.querySelector('.kreader-selection-popup__swatch[data-color="#80CEE1"]').click();

    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      source: "selection",
      tool: "highlight",
      color: "#80CEE1",
      page: 3,
      excerpt: "hola",
    });
    expect(removeAllRanges).toHaveBeenCalled();
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("aplica subrayado desde el popup y permite copiar la selección", async () => {
    mockSelection(0, 4);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    let popup = document.querySelector(".kreader-selection-popup");
    popup.querySelector('[data-action="copy"]').click();
    expect(writeText).toHaveBeenCalledWith("hola");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);

    document.dispatchEvent(new MouseEvent("mouseup"));
    popup = document.querySelector(".kreader-selection-popup");
    popup.querySelector('[data-action="underline"]').click();
    popup.querySelector('.kreader-selection-popup__swatch[data-color="#FF746C"]').click();
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      tool: "underline",
      color: "#FF746C",
      excerpt: "hola",
    });
  });

  it("aplica la anotación directamente con la herramienta activa sin abrir el popup", () => {
    const removeAllRanges = mockSelection(0, 4);
    viewerState.tool = "highlight";
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({ tool: "highlight", excerpt: "hola" });
    expect(removeAllRanges).toHaveBeenCalled();
    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup?.classList.contains("kreader-selection-popup--visible") ?? false).toBe(false);
  });

  it("oculta el popup al desaparecer la selección", () => {
    mockSelection(0, 4);
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));
    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);

    window.getSelection = () => ({
      isCollapsed: true,
      rangeCount: 0,
      getRangeAt: () => null,
      removeAllRanges: () => {},
    });
    document.dispatchEvent(new MouseEvent("mouseup"));
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("oculta el popup al cambiar de modo de documento", () => {
    mockSelection(0, 4);
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));
    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);

    document.dispatchEvent(new CustomEvent("kreader:view-mode", { detail: { type: "epub" } }));
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
  });

  it("ofrece Search solo si el botón está habilitado y busca el texto seleccionado", () => {
    const button = document.createElement("button");
    button.className = "toolbar__button toolbar__button--search";
    document.body.appendChild(button);
    const searchPopup = document.createElement("div");
    searchPopup.className = "toolbar__popup toolbar__popup--search";
    const input = document.createElement("input");
    input.className = "toolbar__popup__search-input";
    searchPopup.appendChild(input);
    document.body.appendChild(searchPopup);

    const searched = [];
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") searched.push(input.value);
    });
    mockSelection(0, 4);
    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });

    button.disabled = true;
    document.dispatchEvent(new MouseEvent("mouseup"));
    let popup = document.querySelector(".kreader-selection-popup");
    expect(popup.querySelector('[data-action="search"]').hidden).toBe(true);

    document.dispatchEvent(new MouseEvent("mouseup"));
    button.disabled = false;
    document.dispatchEvent(new MouseEvent("mouseup"));
    popup = document.querySelector(".kreader-selection-popup");
    const searchAction = popup.querySelector('[data-action="search"]');
    expect(searchAction.hidden).toBe(false);
    searchAction.click();
    expect(searched).toEqual(["hola"]);
    expect(searchPopup.classList.contains("toolbar__popup--visible")).toBe(true);
  });

  it("funciona también en modo scroll usando la página del contenedor", () => {
    const pdfViewer = document.createElement("div");
    pdfViewer.className = "pdfviewer";
    viewer.remove();
    pdfViewer.appendChild(viewer);
    viewer.style.display = "none";
    const scrollContainer = document.createElement("div");
    scrollContainer.id = "scroll-container";
    const wrapper = document.createElement("div");
    wrapper.dataset.page = "5";
    const scrollTextLayer = document.createElement("div");
    scrollTextLayer.className = "textLayer";
    const scrollSpan = document.createElement("span");
    const scrollText = document.createTextNode("texto scroll");
    scrollSpan.appendChild(scrollText);
    scrollTextLayer.appendChild(scrollSpan);
    wrapper.appendChild(scrollTextLayer);
    scrollContainer.appendChild(wrapper);
    pdfViewer.appendChild(scrollContainer);
    document.body.appendChild(pdfViewer);

    const removeAllRanges = vi.fn();
    const range = document.createRange();
    range.setStart(scrollText, 0);
    range.setEnd(scrollText, 5);
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [{ left: 40, top: 200, width: 90, height: 16 }],
    });
    window.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
      removeAllRanges,
    });

    initSelection({ viewer, getCurrentPage: () => 1, getCurrentRotation: () => 0 });
    document.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(true);
    popup.querySelector('[data-action="highlight"]').click();
    popup.querySelector('.kreader-selection-popup__swatch[data-color="#FFEE8C"]').click();

    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      page: 5,
      tool: "highlight",
      color: "#FFEE8C",
      excerpt: "texto",
    });
    expect(removeAllRanges).toHaveBeenCalled();
  });

  it("ofrece Definir en el popup y envía el texto seleccionado al diccionario", () => {
    mockSelection(0, 4);
    const onDictionaryLookup = vi.fn();
    initSelection({
      viewer,
      getCurrentPage: () => 1,
      getCurrentRotation: () => 0,
      onDictionaryLookup,
    });
    document.dispatchEvent(new MouseEvent("mouseup"));

    const popup = document.querySelector(".kreader-selection-popup");
    const action = popup.querySelector('[data-action="dictionary"]');
    expect(action.hidden).toBe(false);
    expect(action.textContent).toContain("Definir");

    action.click();
    expect(onDictionaryLookup).toHaveBeenCalledWith("hola", {
      left: 80,
      top: 220,
      width: 120,
      height: 18,
      right: 200,
      bottom: 238,
    });
    expect(popup.classList.contains("kreader-selection-popup--visible")).toBe(false);
    expect(annotations).toHaveLength(0);
  });
});
