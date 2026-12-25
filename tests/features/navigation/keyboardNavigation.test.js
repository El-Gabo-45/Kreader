import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  getNavigationAction,
  initKeyboardNavigation,
} from "../../../features/navigation/keyboardNavigation.js";
import { setScrollMode } from "../../../shared/state/scrollModeState.js";

function press(key, options = {}, target = document) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

describe("getNavigationAction", () => {
  it("mapea flechas, espacio y PageUp/PageDown", () => {
    expect(getNavigationAction({ key: "ArrowRight" })).toBe("next");
    expect(getNavigationAction({ key: "ArrowDown" })).toBe("next");
    expect(getNavigationAction({ key: "PageDown" })).toBe("next");
    expect(getNavigationAction({ key: " " })).toBe("next");
    expect(getNavigationAction({ key: "ArrowLeft" })).toBe("prev");
    expect(getNavigationAction({ key: "ArrowUp" })).toBe("prev");
    expect(getNavigationAction({ key: "PageUp" })).toBe("prev");
    expect(getNavigationAction({ key: " ", shiftKey: true })).toBe("prev");
    expect(getNavigationAction({ key: "Home" })).toBe("first");
    expect(getNavigationAction({ key: "End" })).toBe("last");
  });

  it("ignora modificadores y teclas ajenas", () => {
    expect(getNavigationAction({ key: "ArrowRight", ctrlKey: true })).toBeNull();
    expect(getNavigationAction({ key: "ArrowRight", metaKey: true })).toBeNull();
    expect(getNavigationAction({ key: "ArrowRight", altKey: true })).toBeNull();
    expect(getNavigationAction({ key: "ArrowRight", shiftKey: true })).toBeNull();
    expect(getNavigationAction({ key: "a" })).toBeNull();
    expect(getNavigationAction({ key: "ArrowRight", defaultPrevented: true })).toBeNull();
  });
});

describe("initKeyboardNavigation", () => {
  let controller;

  beforeEach(() => {
    document.body.innerHTML = "";
    setScrollMode(null);
    const pdf = { type: "pdf", totalPages: 5 };
    const pageController = { setPage: vi.fn(), next: vi.fn(), prev: vi.fn() };
    controller = initKeyboardNavigation({ pdf, pageController });
    controller.pageController = pageController;
    controller.pdf = pdf;
  });

  afterEach(() => {
    controller?.destroy?.();
    document.body.innerHTML = "";
    setScrollMode(null);
  });

  it("pasa a la página siguiente y anterior con flechas y espacio", () => {
    press("ArrowRight");
    expect(controller.pageController.next).toHaveBeenCalledTimes(1);

    press("ArrowLeft");
    expect(controller.pageController.prev).toHaveBeenCalledTimes(1);

    press(" ");
    expect(controller.pageController.next).toHaveBeenCalledTimes(2);

    press(" ", { shiftKey: true });
    expect(controller.pageController.prev).toHaveBeenCalledTimes(2);
  });

  it("va al principio y al final con Home/End", () => {
    press("Home");
    expect(controller.pageController.setPage).toHaveBeenLastCalledWith(1);

    press("End");
    expect(controller.pageController.setPage).toHaveBeenLastCalledWith(5);
  });

  it("no navega mientras se escribe en un input", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    const event = press("ArrowRight", {}, input);

    expect(controller.pageController.next).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("no navega en modo scroll", () => {
    setScrollMode({ goToPage: vi.fn() });
    press("PageDown");
    expect(controller.pageController.next).not.toHaveBeenCalled();
  });

  it("no interfiere con el modo presentación", () => {
    const overlay = document.createElement("div");
    overlay.id = "presentation-overlay";
    overlay.style.display = "flex";
    document.body.appendChild(overlay);

    press("ArrowRight");
    expect(controller.pageController.next).not.toHaveBeenCalled();
  });

  it("no interfiere con el modo presentación de un libro", () => {
    const viewer = document.createElement("main");
    viewer.className = "pdfviewer pdfviewer--epub pdfviewer--presentation";
    document.body.appendChild(viewer);

    press("ArrowRight");
    expect(controller.pageController.next).not.toHaveBeenCalled();
  });

  it("no navega con el menú de navegación abierto", () => {
    const popup = document.createElement("div");
    popup.className = "toolbar__popup toolbar__popup--navigation toolbar__popup--visible";
    document.body.appendChild(popup);

    press("ArrowRight");
    expect(controller.pageController.next).not.toHaveBeenCalled();
  });

  it("en EPUB usa next/prev del renderer si no hay pageController", () => {
    controller.destroy();
    const pdf = { type: "epub", totalPages: 3, next: vi.fn(), prev: vi.fn() };
    controller = initKeyboardNavigation({ pdf });

    press("ArrowRight");
    expect(pdf.next).toHaveBeenCalledTimes(1);

    press("PageUp");
    expect(pdf.prev).toHaveBeenCalledTimes(1);
  });


  it("invierte flechas horizontales en EPUB RTL y deja igual espacio y verticales", () => {
    controller.destroy();
    const pdf = {
      type: "epub",
      totalPages: 3,
      isRtl: () => true,
      next: vi.fn(),
      prev: vi.fn(),
    };
    controller = initKeyboardNavigation({ pdf });

    press("ArrowLeft");
    expect(pdf.next).toHaveBeenCalledTimes(1);
    press("ArrowRight");
    expect(pdf.prev).toHaveBeenCalledTimes(1);
    press(" ");
    expect(pdf.next).toHaveBeenCalledTimes(2);
    press("PageDown");
    expect(pdf.next).toHaveBeenCalledTimes(3);
    press("ArrowDown");
    expect(pdf.next).toHaveBeenCalledTimes(4);
    press("ArrowUp");
    expect(pdf.prev).toHaveBeenCalledTimes(2);
  });

  it("no pasa página con Space si hay un botón enfocado", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    press(" ", {}, button);
    expect(controller.pageController.next).not.toHaveBeenCalled();
  });
});
