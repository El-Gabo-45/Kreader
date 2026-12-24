/**
 * Conecta el popup de búsqueda del lector con el documento activo.
 *
 * En PDF conserva el motor existente sobre `.textLayer`. En EPUB delega en el
 * renderer de foliate-js, que busca en todas las secciones y navega/gestiona
 * los resaltados del libro sin tocar el flujo de PDF.
 */

import * as searchEngine from "../search/engine.js";
import { viewerState, getColor } from "../../shared/state/viewerState.js";

function isEpubDocument(pdf) {
  return pdf?.type === "epub";
}

export function initDocumentSearch({ pdf, textLayer } = {}) {
  const input = document.querySelector(".toolbar__popup__search-input");
  const nextBtn = document.querySelector(".toolbar__popup__search-button--next");
  const prevBtn = document.querySelector(".toolbar__popup__search-button--prev");
  const highlightBtn = document.querySelector(".toolbar__popup__search-button--highlight");
  const underlineBtn = document.querySelector(".toolbar__popup__search-button--underline");

  if (!input) return null;

  function searchCurrentDocument() {
    if (!isEpubDocument(pdf)) {
      searchEngine.searchWords({ container: textLayer, word: input.value });
      return;
    }
    Promise.resolve(pdf?.search?.(input.value)).catch((error) => {
      console.warn(error);
    });
  }

  function goToNextMatch() {
    if (!isEpubDocument(pdf)) {
      searchEngine.searchNext();
      return;
    }
    Promise.resolve(pdf?.searchNext?.()).catch((error) => {
      console.warn(error);
    });
  }

  function goToPreviousMatch() {
    if (!isEpubDocument(pdf)) {
      searchEngine.searchPrev();
      return;
    }
    Promise.resolve(pdf?.searchPrev?.()).catch((error) => {
      console.warn(error);
    });
  }

  function applyMatchesAsAnnotation(tool) {
    const color = getColor();
    viewerState.tool = tool;
    try {
      if (isEpubDocument(pdf)) {
        if (tool === "underline") pdf?.underlineSearchMatches?.({ color });
        else pdf?.highlightSearchMatches?.({ color });
      } else if (tool === "underline") {
        searchEngine.underlineMatches({ color });
      } else {
        searchEngine.highlightMatches({ color });
      }
    } finally {
      viewerState.tool = null;
    }
  }

  function onInputKeyDown(event) {
    if (event.key !== "Enter") return;
    event.preventDefault?.();
    searchCurrentDocument();
  }

  function onHighlightClick() {
    applyMatchesAsAnnotation("highlight");
  }

  function onUnderlineClick() {
    applyMatchesAsAnnotation("underline");
  }

  input.addEventListener("keydown", onInputKeyDown);
  nextBtn?.addEventListener("click", goToNextMatch);
  prevBtn?.addEventListener("click", goToPreviousMatch);
  highlightBtn?.addEventListener("click", onHighlightClick);
  underlineBtn?.addEventListener("click", onUnderlineClick);

  function onViewModeChanged() {
    // Al cambiar de documento los resultados del PDF anterior ya no son válidos.
    try {
      searchEngine.clearMatches?.();
      searchEngine.resetActiveSearch?.();
    } catch {
      // El motor de PDF puede no estar inicializado en algunos arranques.
    }
  }
  document.addEventListener("kreader:view-mode", onViewModeChanged);

  return {
    search: searchCurrentDocument,
    next: goToNextMatch,
    prev: goToPreviousMatch,
    destroy() {
      input.removeEventListener("keydown", onInputKeyDown);
      nextBtn?.removeEventListener("click", goToNextMatch);
      prevBtn?.removeEventListener("click", goToPreviousMatch);
      highlightBtn?.removeEventListener("click", onHighlightClick);
      underlineBtn?.removeEventListener("click", onUnderlineClick);
      document.removeEventListener("kreader:view-mode", onViewModeChanged);
    },
  };
}


/**
 * Rellena el popup de búsqueda con un texto (por ejemplo, una selección del
 * libro) y lanza la búsqueda como si se pulsara Enter en el campo.
 */
export function searchTextInPopup(text) {
  const button = document.querySelector(".toolbar__button--search");
  const searchPopup = document.querySelector(".toolbar__popup--search");
  const input = document.querySelector(".toolbar__popup__search-input");
  if (!input || button?.disabled) return false;
  if (searchPopup && !searchPopup.classList.contains("toolbar__popup--visible")) {
    button?.click?.();
    if (!searchPopup.classList.contains("toolbar__popup--visible")) {
      searchPopup.classList.add("toolbar__popup--visible");
    }
  }
  input.value = text;
  input.focus?.();
  input.select?.();
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  return true;
}
