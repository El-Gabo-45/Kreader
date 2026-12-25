import { t } from "../../shared/i18n/index.js";
import { isScrollMode } from "../../shared/state/scrollModeState.js";
import { clampPageNumber, isEditableTarget, isInteractiveTarget } from "./navigationModel.js";

/**
 * Traduce una pulsación de teclado en una acción de navegación del lector.
 * Devuelve null si la tecla no corresponde o si hay modificadores.
 */
export function getNavigationAction(event) {
  if (!event || event.defaultPrevented) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.shiftKey && event.key !== " ") return null;

  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
      return "next";
    case " ":
      return event.shiftKey ? "prev" : "next";
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}

function isRtlReading(pdf) {
  try {
    if (typeof pdf?.isRtl === "function") return Boolean(pdf.isRtl());
    if (typeof pdf?.getReadingDirection === "function") {
      return pdf.getReadingDirection() === "rtl";
    }
  } catch {
    // continuar con el valor por defecto
  }
  return false;
}

function isPresentationActive() {
  const overlay = document.getElementById("presentation-overlay");
  if (overlay && overlay.style.display !== "none") return true;
  return Boolean(document.querySelector(".pdfviewer.pdfviewer--presentation"));
}

function isNavigationMenuOpen() {
  return Boolean(document.querySelector(".toolbar__popup--navigation.toolbar__popup--visible"));
}

function getTotalPages(pdf) {
  const total = Number(pdf?.totalPages);
  if (Number.isFinite(total) && total > 0) return Math.round(total);
  const input = document.querySelector(".toolbar__input--page");
  const max = Number(input?.max);
  if (Number.isFinite(max) && max > 0) return Math.round(max);
  return 0;
}

function getCurrentPage(pdf, pageController) {
  try {
    const fromController = Number(pageController?.getPage?.());
    if (Number.isFinite(fromController) && fromController > 0) {
      return Math.round(fromController);
    }
  } catch {
    // continuar con el renderer
  }
  try {
    const fromPdf = Number(pdf?.getCurrentPage?.());
    if (Number.isFinite(fromPdf) && fromPdf > 0) return Math.round(fromPdf);
  } catch {
    // continuar con el input
  }
  const input = Number(document.querySelector(".toolbar__input--page")?.value);
  return Number.isFinite(input) && input > 0 ? Math.round(input) : 1;
}

/**
 * Navegación por teclado del documento activo (PDF y EPUB).
 * Ignora inputs, contenteditable, modos especiales y el modo presentación.
 */
export function initKeyboardNavigation({ pdf, pageController } = {}) {
  function navigateToPage(page) {
    const total = getTotalPages(pdf);
    const target = clampPageNumber(page, total || page);
    if (typeof pageController?.setPage === "function") {
      return pageController.setPage(target);
    }
    return pdf?.renderPage?.(target);
  }

  function step(direction) {
    if (direction > 0 && typeof pageController?.next === "function") {
      return pageController.next();
    }
    if (direction < 0 && typeof pageController?.prev === "function") {
      return pageController.prev();
    }

    if (!isScrollMode() && pdf?.type === "epub") {
      const method = direction > 0 ? "next" : "prev";
      if (typeof pdf?.[method] === "function") return pdf[method]();
    }

    const current = getCurrentPage(pdf, pageController);
    return navigateToPage(current + direction);
  }

  function perform(action) {
    if (action === "next") return step(1);
    if (action === "prev") return step(-1);

    const total = getTotalPages(pdf);
    if (action === "first") return navigateToPage(1);
    if (action === "last") return navigateToPage(total || getCurrentPage(pdf, pageController));
    return undefined;
  }

  function onKeyDown(event) {
    if (isPresentationActive()) return;
    if (isNavigationMenuOpen()) return;
    if (isScrollMode()) return;
    if (isEditableTarget(event.target)) return;

    let action = getNavigationAction(event);
    if (!action) return;
    if (
      (action === "next" || action === "prev") &&
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      isRtlReading(pdf)
    ) {
      action = action === "next" ? "prev" : "next";
    }

    // Space sobre un control enfocado debe activar el control, no pasar página.
    if (event.key === " " && isInteractiveTarget(event.target)) return;

    event.preventDefault();
    try {
      const result = perform(action);
      if (result && typeof result.catch === "function") {
        result.catch((error) => console.warn(t("keyboard.navigateFailed"), error));
      }
    } catch (error) {
      console.warn(t("keyboard.navigateFailed"), error);
    }
  }

  document.addEventListener("keydown", onKeyDown);

  return {
    destroy: () => document.removeEventListener("keydown", onKeyDown),
    navigate: perform,
  };
}
