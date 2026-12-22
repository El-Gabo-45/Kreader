/**
 * viewerState.js - Compatibilidad hacia atrás.
 * Proxy puro sobre appState.js (Single Source of Truth).
 * No mantiene copias locales: todos los getters/setters leen/escriben
 * directamente en appState para evitar desincronización.
 */
import {
  getTool,
  setTool,
  getColor,
  setColor,
  getThickness,
  setThickness,
  getPage,
  setPage,
  getZoom,
  setZoom,
  getRotation,
  setRotation,
  setColors,
  getCustomColors,
  addCustomColor,
} from "./appState.js";

export const viewerState = {
  get tool() {
    return getTool();
  },
  set tool(v) {
    setTool(v);
  },
  get color() {
    return getColor();
  },
  set color(v) {
    setColors(v);
  },
  get page() {
    return getPage();
  },
  set page(v) {
    setPage(v);
  },
  get zoom() {
    return getZoom();
  },
  set zoom(v) {
    setZoom(v);
  },
  get rotation() {
    return getRotation();
  },
  set rotation(v) {
    setRotation(v);
  },
  get thickness() {
    return getThickness();
  },
  set thickness(v) {
    // thickness se establece como objeto completo, aplicar cada clave
    Object.entries(v).forEach(([tool, val]) => setThickness(tool, val));
  },
};

export { setTool, setThickness, setColor, getColor, setColors, getCustomColors, addCustomColor };
