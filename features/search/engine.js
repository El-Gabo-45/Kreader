/**
 * search/engine.js - Orquestador de búsqueda.
 * search/engine.js - Search orchestrator.
 *
 * Coordina entre capas separadas sin mezclar responsabilidades:
 *   - matcher.js    -> lógica pura de búsqueda en DOM
 *   - appState      -> estado de búsqueda (matches, currentIndex, overlays)
 *   - searchRenderer-> render de overlays en el DOM
 *   - annotations   -> aplicar/remover anotaciones de búsqueda
 * 
 * Coordination between separate layers without mixing responsibilities:
 * 
 *   - matcher.js -> pure DOM search logic
 *   - appState -> search state (matches, currentIndex, overlays)
 *   - searchRenderer -> render overlays in the DOM
 *
 * No contiene lógica de búsqueda pura, ni render directo, ni manipulación de DOM.
 * Does not contain pure search logic, nor direct rendering, nor DOM manipulation.
 */

import { getSearchState } from "../../shared/state/appState.js";
import { findMatches, getSearchLayers } from "./matcher.js";
import { renderSearchOverlays, clearSearchOverlays } from "./searchRenderer.js";
import { applySearchAnnotation, removeSearchAnnotations } from "../annotations/index.js";

export { setCurrentPageGetter, setOverlayContainer } from "../../shared/state/appState.js";
export { renderSearchAnnotations } from "../annotations/index.js";

// Estado interno de toggle (tool + palabra activa)
// Internal toggle state (active tool + word)
const activeSearch = { tool: null, word: null };

export function activeSearchIs(tool, word) {
  return activeSearch.tool === tool && activeSearch.word === word;
}

export function resetActiveSearch() {
  activeSearch.tool = null;
  activeSearch.word = null;
}

export function hasMatches() {
  const { matches } = getSearchState();
  return matches.length > 0;
}

export function clearMatches() {
  const state = getSearchState();
  clearSearchOverlays();
  state.matches = [];
  state.currentIndex = -1;
}

export function searchWords({ container: textLayer, word }) {
  const state = getSearchState();
  clearMatches();

  if (typeof word !== "string" || !word.trim()) return state.matches;

  const layers = getSearchLayers(textLayer);
  const matches = findMatches({ layers, word });

  state.matches.push(...matches);

  if (state.matches.length > 0) {
    state.currentIndex = 0;
    renderSearchOverlays();
  }

  return state.matches;
}

export function searchNext() {
  const state = getSearchState();
  if (!state.matches.length) return;
  state.currentIndex = (state.currentIndex + 1) % state.matches.length;
  renderSearchOverlays();
}

export function searchPrev() {
  const state = getSearchState();
  if (!state.matches.length) return;
  state.currentIndex = (state.currentIndex - 1 + state.matches.length) % state.matches.length;
  renderSearchOverlays();
}

export function highlightMatches({ color, word }) {
  // Toggle: misma herramienta y misma palabra -> desactivar
  // Toggle: same tool and same word -> deactivate
  if (activeSearch.tool === "highlight" && activeSearch.word === word) {
    removeSearchAnnotations({ tool: "highlight", word });
    activeSearch.tool = null;
    activeSearch.word = null;
    clearSearchOverlays();
    return;
  }

  // Cambio de herramienta: eliminar anotaciones de herramienta previa para esta palabra
  // Change of tool: remove previous tool annotations for this word
  if (activeSearch.tool && activeSearch.tool !== "highlight" && activeSearch.word === word) {
    removeSearchAnnotations({ tool: activeSearch.tool, word });
  }

  const state = getSearchState();
  applySearchAnnotation({ color, tool: "highlight", matches: state.matches, word });
  activeSearch.tool = "highlight";
  activeSearch.word = word;
  clearSearchOverlays();
  state.currentIndex = -1;
}

export function underlineMatches({ color, word }) {
  // Toggle: misma herramienta y misma palabra -> desactivar
  // Toggle: same tool and same word -> deactivate
  if (activeSearch.tool === "underline" && activeSearch.word === word) {
    removeSearchAnnotations({ tool: "underline", word });
    activeSearch.tool = null;
    activeSearch.word = null;
    clearSearchOverlays();
    return;
  }

  // Cambio de herramienta: eliminar anotaciones de herramienta previa para esta palabra
  // Change of tool: remove previous tool annotations for this word
  if (activeSearch.tool && activeSearch.tool !== "underline" && activeSearch.word === word) {
    removeSearchAnnotations({ tool: activeSearch.tool, word });
  }

  const state = getSearchState();
  applySearchAnnotation({ color, tool: "underline", matches: state.matches, word });
  activeSearch.tool = "underline";
  activeSearch.word = word;
  clearSearchOverlays();
  state.currentIndex = -1;
}
