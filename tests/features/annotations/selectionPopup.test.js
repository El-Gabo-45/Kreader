import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  createSelectionPopup,
  DEFAULT_HIGHLIGHT_COLOR,
  SELECTION_COLORS,
  copyTextToClipboard,
} from "../../../features/annotations/selectionPopup.js";
import { addCustomColor } from "../../../shared/state/viewerState.js";

function stubPopupBounds(root, width = 260, height = 52) {
  root.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
  });
}

function setViewport(width, height) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}

function selectableRect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

describe("selectionPopup", () => {
  let popup;

  beforeEach(() => {
    document.body.innerHTML = "";
    setViewport(500, 700);
    popup = createSelectionPopup(document);
    stubPopupBounds(popup.element);
  });

  afterEach(() => {
    popup?.destroy();
    popup = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("construye las acciones con etiquetas accesibles y paleta de colores", () => {
    const root = popup.element;
    const actions = Array.from(root.querySelectorAll(".kreader-selection-popup__action")).map(
      (button) => button.dataset.action,
    );
    expect(actions).toEqual([
      "highlight",
      "underline",
      "copy",
      "dictionary",
      "speak",
      "search",
      "share",
    ]);
    expect(root.querySelector('[data-action="highlight"]').textContent).toContain("Resaltar");
    expect(root.querySelector('[data-action="underline"]').textContent).toContain("Subrayar");
    expect(root.querySelector('[data-action="copy"]').textContent).toContain("Copiar");
    expect(root.querySelector('[data-action="dictionary"]').textContent).toContain("Definir");

    const swatches = root.querySelectorAll(".kreader-selection-popup__swatch");
    expect(swatches).toHaveLength(SELECTION_COLORS.length);
    expect(swatches[0].dataset.color).toBe(DEFAULT_HIGHLIGHT_COLOR);
    expect(swatches[0].style.getPropertyValue("--swatch-color")).toBe(DEFAULT_HIGHLIGHT_COLOR);
  });

  it("muestra el popup encima de la selección y lo voltea debajo si no cabe", () => {
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    expect(popup.isOpen()).toBe(true);
    expect(popup.element.classList.contains("kreader-selection-popup--visible")).toBe(true);
    expect(popup.element.dataset.placement).toBe("top");
    expect(popup.element.style.top).toBe("238px");
    expect(popup.element.style.left).toBe("30px");
    expect(popup.element.style.getPropertyValue("--selection-popup-arrow-x")).toBe("130px");

    popup.show({ key: "b", text: "arriba", rect: selectableRect(100, 10, 120, 20) });
    expect(popup.element.dataset.placement).toBe("bottom");
    expect(popup.element.style.top).toBe("40px");
  });

  it("limita el popup a los bordes del viewport", () => {
    popup.show({ key: "edge", text: "borde", rect: selectableRect(0, 300, 20, 20) });
    expect(popup.element.style.left).toBe("8px");
    expect(popup.element.style.getPropertyValue("--selection-popup-arrow-x")).toBe("16px");

    popup.show({ key: "edge-r", text: "borde", rect: selectableRect(480, 300, 20, 20) });
    const maxLeft = 500 - 260 - 8;
    expect(popup.element.style.left).toBe(`${maxLeft}px`);
  });

  it("abre la paleta de color y aplica el color elegido al resaltado", () => {
    const onHighlight = vi.fn();
    popup.show({
      key: "a",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onHighlight,
    });
    const palette = popup.element.querySelector(".kreader-selection-popup__palette");
    expect(palette.hidden).toBe(true);

    const highlight = popup.element.querySelector('[data-action="highlight"]');
    highlight.click();
    expect(palette.hidden).toBe(false);
    expect(highlight.getAttribute("aria-expanded")).toBe("true");
    expect(palette.getAttribute("aria-label")).toBe("Color de resaltado");

    const swatch = popup.element.querySelector(
      `.kreader-selection-popup__swatch[data-color="${SELECTION_COLORS[2].color}"]`,
    );
    swatch.click();
    expect(onHighlight).toHaveBeenCalledWith(SELECTION_COLORS[2].color);
    expect(popup.isOpen()).toBe(false);
    expect(palette.hidden).toBe(true);
    expect(highlight.getAttribute("aria-expanded")).toBe("false");
  });

  it("aplica color al subrayado y recuerda el último color usado", () => {
    const onHighlight = vi.fn();
    const onUnderline = vi.fn();
    popup.show({
      key: "a",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onHighlight,
      onUnderline,
    });

    popup.element.querySelector('[data-action="highlight"]').click();
    popup.element
      .querySelector(`.kreader-selection-popup__swatch[data-color="${SELECTION_COLORS[1].color}"]`)
      .click();

    popup.show({
      key: "b",
      text: "mundo",
      rect: selectableRect(100, 300, 120, 20),
      onHighlight,
      onUnderline,
    });
    const highlightDot = popup.element.querySelector(".kreader-selection-popup__color-dot");
    expect(highlightDot.style.backgroundColor).toBeTruthy();

    popup.element.querySelector('[data-action="underline"]').click();
    const palette = popup.element.querySelector(".kreader-selection-popup__palette");
    expect(palette.getAttribute("aria-label")).toBe("Color de subrayado");
    const selected = Array.from(palette.querySelectorAll(".kreader-selection-popup__swatch")).some(
      (swatch) => swatch.getAttribute("aria-pressed") === "true",
    );
    expect(selected).toBe(false);

    popup.element
      .querySelector(`.kreader-selection-popup__swatch[data-color="${SELECTION_COLORS[3].color}"]`)
      .click();
    expect(onUnderline).toHaveBeenCalledWith(SELECTION_COLORS[3].color);

    popup.show({
      key: "c",
      text: "otra vez",
      rect: selectableRect(100, 300, 120, 20),
      onUnderline,
    });
    popup.element.querySelector('[data-action="underline"]').click();
    const remembered = popup.element.querySelector(
      `.kreader-selection-popup__swatch[data-color="${SELECTION_COLORS[3].color}"]`,
    );
    expect(remembered.getAttribute("aria-pressed")).toBe("true");
    expect(remembered.classList.contains("kreader-selection-popup__swatch--selected")).toBe(true);
  });

  it("alterna la paleta al pulsar dos veces la misma acción", () => {
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    const highlight = popup.element.querySelector('[data-action="highlight"]');
    const palette = popup.element.querySelector(".kreader-selection-popup__palette");

    highlight.click();
    expect(palette.hidden).toBe(false);
    highlight.click();
    expect(palette.hidden).toBe(true);
    expect(highlight.getAttribute("aria-expanded")).toBe("false");
  });

  it("copia el texto seleccionado y cierra el popup", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    popup.show({ key: "a", text: "texto copiado", rect: selectableRect(100, 300, 120, 20) });

    popup.element.querySelector('[data-action="copy"]').click();
    expect(popup.isOpen()).toBe(false);
    expect(writeText).toHaveBeenCalledWith("texto copiado");
    await Promise.resolve();
  });

  it("usa el fallback de copia cuando no hay portapapeles moderno", async () => {
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    await copyTextToClipboard("hola", window);
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("muestra Search, Definir y Share solo cuando están disponibles", () => {
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    expect(popup.element.querySelector('[data-action="search"]').hidden).toBe(true);
    expect(popup.element.querySelector('[data-action="share"]').hidden).toBe(true);
    expect(popup.element.querySelector('[data-action="dictionary"]').hidden).toBe(true);

    const onSearch = vi.fn();
    const onShare = vi.fn();
    const onDictionary = vi.fn();
    popup.show({
      key: "a",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onSearch,
      onShare,
      onDictionary,
    });
    expect(popup.element.querySelector('[data-action="search"]').hidden).toBe(false);
    expect(popup.element.querySelector('[data-action="share"]').hidden).toBe(false);
    expect(popup.element.querySelector('[data-action="dictionary"]').hidden).toBe(false);
  });

  it("invoca las acciones de búsqueda, definición y compartir", () => {
    const onSearch = vi.fn();
    const onShare = vi.fn((text) => text);
    const onDictionary = vi.fn();
    popup.show({
      key: "a",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onSearch,
      onShare,
      onDictionary,
    });
    popup.element.querySelector('[data-action="search"]').click();
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(popup.isOpen()).toBe(false);

    popup.show({
      key: "a",
      text: "definir",
      rect: selectableRect(100, 300, 120, 20),
      onDictionary,
    });
    popup.element.querySelector('[data-action="dictionary"]').click();
    expect(onDictionary).toHaveBeenCalledWith("definir", {
      left: 100,
      top: 300,
      width: 120,
      height: 20,
      right: 220,
      bottom: 320,
    });
    expect(popup.isOpen()).toBe(false);

    popup.show({
      key: "a",
      text: "compartir",
      rect: selectableRect(100, 300, 120, 20),
      onShare,
    });
    popup.element.querySelector('[data-action="share"]').click();
    expect(onShare).toHaveBeenCalledWith("compartir");
    expect(popup.isOpen()).toBe(false);
  });

  it("muestra Escuchar solo con lector disponible y envía el texto seleccionado", () => {
    const onSpeak = vi.fn();
    popup.show({
      key: "a",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onSpeak,
    });
    const speak = popup.element.querySelector('[data-action="speak"]');
    expect(speak.hidden).toBe(false);
    speak.click();
    expect(onSpeak).toHaveBeenCalledWith("hola");
    expect(popup.isOpen()).toBe(false);

    popup.show({ key: "b", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    expect(speak.hidden).toBe(true);
  });

  it("cierra al pulsar fuera, con Escape, al hacer scroll o redimensionar", () => {
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    document.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(popup.isOpen()).toBe(false);

    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(popup.isOpen()).toBe(false);

    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    window.dispatchEvent(new Event("scroll"));
    expect(popup.isOpen()).toBe(false);

    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    window.dispatchEvent(new Event("resize"));
    expect(popup.isOpen()).toBe(false);
  });

  it("no cierra al pulsar dentro del popup y mantiene la interacción temporal", () => {
    vi.useFakeTimers();
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    const highlight = popup.element.querySelector('[data-action="highlight"]');
    highlight.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(popup.isOpen()).toBe(true);
    expect(popup.isInteracting()).toBe(true);

    vi.advanceTimersByTime(600);
    expect(popup.isInteracting()).toBe(false);
    vi.useRealTimers();
  });

  it("actualiza la configuración cuando se vuelve a mostrar la misma selección", () => {
    const first = vi.fn();
    const second = vi.fn();
    popup.show({
      key: "same",
      text: "hola",
      rect: selectableRect(100, 300, 120, 20),
      onHighlight: first,
    });
    popup.element.querySelector('[data-action="highlight"]').click();
    expect(popup.element.querySelector(".kreader-selection-popup__palette").hidden).toBe(false);

    popup.show({
      key: "same",
      text: "hola",
      rect: selectableRect(100, 200, 120, 20),
      onHighlight: second,
    });
    expect(popup.element.querySelector(".kreader-selection-popup__palette").hidden).toBe(false);
    expect(popup.element.style.top).toBe("138px");

    popup.element
      .querySelector(`.kreader-selection-popup__swatch[data-color="${SELECTION_COLORS[0].color}"]`)
      .click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(SELECTION_COLORS[0].color);
  });

  it("muestra en la paleta los colores personalizados creados en la barra", () => {
    addCustomColor("#123456");
    const swatches = Array.from(popup.element.querySelectorAll(".kreader-selection-popup__swatch"));
    const custom = swatches.find((swatch) => swatch.dataset.color === "#123456");
    expect(custom).toBeDefined();
    expect(custom.dataset.name).toBe("Personalizado");
    expect(custom.style.getPropertyValue("--swatch-color")).toBe("#123456");

    const secondPopup = createSelectionPopup(document);
    const secondSwatch = secondPopup.element.querySelector(
      '.kreader-selection-popup__swatch[data-color="#123456"]',
    );
    expect(secondSwatch).not.toBeNull();
    secondPopup.destroy();
    localStorage.removeItem("kreader_custom_colors");
  });

  it("oculta el popup al destruirlo", () => {
    popup.show({ key: "a", text: "hola", rect: selectableRect(100, 300, 120, 20) });
    expect(document.querySelector(".kreader-selection-popup")).not.toBeNull();
    popup.destroy();
    expect(document.querySelector(".kreader-selection-popup")).toBeNull();
    popup = null;
  });
});
