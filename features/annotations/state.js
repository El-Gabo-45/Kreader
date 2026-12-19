/**
 * annotations/state.js - Compatibilidad hacia atrás.
 * Re-exporta desde appState.js (Single Source of Truth).
 */
import {
  getAnnotations,
  clearAnnotations,
  addAnnotation,
  removeAnnotations,
  findAnnotations,
} from "../../shared/state/appState.js";

export const annotations = getAnnotations();

export { clearAnnotations, addAnnotation, removeAnnotations, findAnnotations };
