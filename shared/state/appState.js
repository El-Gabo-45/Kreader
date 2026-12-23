/**
 * AppState - Single Source of Truth para el estado de la aplicación.
 *
 * Consolidación de los estados previamente repartidos en:
 *   - shared/state/viewerState.js
 *   - features/annotations/state.js
 *   - features/search/state.js
 *
 * Cada dominio expone sus propios getters/setters para evitar
 * acoplamiento directo entre módulos.
 */

// --- Herramienta activa ---
let tool = null;
let color = {
  highlight: "#ffff00",
  underline: "#000000",
  default: "#ffff00",
};
let thickness = { highlight: 10, underline: 2 };

const CUSTOM_COLORS_STORAGE_KEY = "kreader_custom_colors";
let customColors = loadCustomColors();

function normalizeHexColor(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const hex = raw.startsWith("#") ? raw : `#${raw}`;
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : null;
}

function loadCustomColors() {
  try {
    const raw = localStorage.getItem(CUSTOM_COLORS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const out = [];
    for (const item of parsed) {
      const normalized = normalizeHexColor(item);
      if (normalized && !out.includes(normalized)) out.push(normalized);
    }
    return out;
  } catch {
    return [];
  }
}

function persistCustomColors() {
  try {
    localStorage.setItem(CUSTOM_COLORS_STORAGE_KEY, JSON.stringify(customColors));
  } catch {
    // ignore
  }
}

// --- Página y zoom ---
let page = 1;
let zoom = 1.5;
let rotation = 0;

// --- Búsqueda ---
const searchState = {
  matches: [],
  currentIndex: -1,
  overlays: [],
  container: document.body,
  getCurrentPageFn: () => 1,
};

// --- Anotaciones ---
const annotations = [];

// =====================================================================
// Herramienta activa
// =====================================================================
export function getTool() {
  return tool;
}
export function setTool(t) {
  tool = t;
}

export function getColor() {
  const t = tool;
  if (t && t in color) return color[t];
  return color.default;
}

export function setColor(c) {
  const t = tool;
  if (t && t in color) color[t] = c;
  else color.default = c;
}

export function setColors(newColors) {
  color = { ...color, ...newColors };
}

export function getCustomColors() {
  return [...customColors];
}

export function addCustomColor(value) {
  const normalized = normalizeHexColor(value);
  if (!normalized || customColors.includes(normalized)) return normalized;
  customColors.push(normalized);
  persistCustomColors();
  if (typeof document !== "undefined") {
    document.dispatchEvent(
      new CustomEvent("kreader:custom-colors-changed", { detail: { colors: getCustomColors() } }),
    );
  }
  return normalized;
}

export function getThickness() {
  return { ...thickness };
}
export function setThickness(t, v) {
  thickness[t] = v;
}

// =====================================================================
// Página, zoom, rotación
// =====================================================================
export function getPage() {
  return page;
}
export function setPage(p) {
  page = p;
}

export function getZoom() {
  return zoom;
}
export function setZoom(z) {
  zoom = z;
}

export function getRotation() {
  return rotation;
}
export function setRotation(r) {
  rotation = r;
}

// =====================================================================
// Estado de búsqueda
// =====================================================================
export function getSearchState() {
  return searchState;
}

export function setCurrentPageGetter(fn) {
  if (typeof fn === "function") searchState.getCurrentPageFn = fn;
}

export function setOverlayContainer(el) {
  if (el instanceof HTMLElement) searchState.container = el;
}

// =====================================================================
// Anotaciones
// =====================================================================
export function getAnnotations() {
  return annotations;
}
export function clearAnnotations() {
  annotations.length = 0;
}
export function addAnnotation(ann) {
  annotations.push(ann);
}
export function removeAnnotations(predicate) {
  let removed = 0;
  for (let i = annotations.length - 1; i >= 0; i--) {
    if (predicate(annotations[i])) {
      annotations.splice(i, 1);
      removed++;
    }
  }
  return removed;
}
export function findAnnotations(predicate) {
  return annotations.filter(predicate);
}
