/**
 * search/state.js - Compatibilidad hacia atrás.
 * search/state.js - Backwards compatibility.
 * Re-exporta desde appState.js (Single Source of Truth).
 * re-exports from appState.js (Single Source of Truth).
 */
import {
  getSearchState,
  setCurrentPageGetter,
  setOverlayContainer,
} from "../../shared/state/appState.js";

export const state = getSearchState();

export { setCurrentPageGetter, setOverlayContainer };

// Exportar getCurrentPageFn como función separada para compatibilidad
// con módulos que lo importan directamente (ej. scrollModeController)
// Exports getCurrentPageFn as a separate function for compatibility with modules that import it directly(e.g. scrollModeController)
export function getCurrentPageFn() {
  return getSearchState().getCurrentPageFn();
}
