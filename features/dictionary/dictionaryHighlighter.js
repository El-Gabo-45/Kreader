/**
 * Resaltado temporal de la palabra consultada con el atajo de diccionario.
 *
 * Usa CSS Custom Highlight API cuando está disponible (también dentro de los
 * iframes EPUB) para no alterar el DOM ni crear una selección que dispare el
 * popup de selección. Como respaldo dibuja un rectángulo fijo sobre el rango.
 */

import { getRangeViewportRect } from "../../shared/annotations/selectionGeometry.js";

export const DICTIONARY_HIGHLIGHT_NAME = "kreader-dictionary-word";
const STYLE_ATTR = "data-kreader-dictionary-highlight-style";
const OVERLAY_CLASS = "kreader-dictionary-highlight-layer";
const RECT_CLASS = "kreader-dictionary-highlight-rect";
const HIGHLIGHT_COLOR = "rgba(255, 196, 0, 0.48)";

function getHighlightApi(doc) {
  const win = doc?.defaultView;
  if (!win) return null;
  const registry = win.CSS?.highlights;
  const HighlightCtor = win.Highlight || globalThis.Highlight;
  if (!registry || typeof HighlightCtor !== "function") return null;
  if (typeof registry.set !== "function") return null;
  return { registry, HighlightCtor, win };
}

function ensureHighlightStyle(doc) {
  if (!doc || doc.querySelector?.(`style[${STYLE_ATTR}]`)) return;
  const style = doc.createElement("style");
  style.setAttribute(STYLE_ATTR, "");
  style.textContent = `::highlight(${DICTIONARY_HIGHLIGHT_NAME}) { background-color: ${HIGHLIGHT_COLOR}; }`;
  (doc.head || doc.documentElement)?.appendChild(style);
}

export function createDictionaryHighlighter({ document: topDocument = globalThis.document } = {}) {
  const cssDocs = new Map();
  const listenerWins = new Set();
  let active = null;
  let overlay = null;

  function detachFallbackListeners() {
    for (const win of listenerWins) {
      try {
        win.removeEventListener("scroll", redrawFallback, true);
        win.removeEventListener("resize", redrawFallback);
      } catch {
        // La ventana pudo destruirse al cerrar un iframe EPUB.
      }
    }
    listenerWins.clear();
  }

  function attachFallbackListener(win) {
    if (!win || listenerWins.has(win)) return;
    try {
      win.addEventListener("scroll", redrawFallback, true);
      win.addEventListener("resize", redrawFallback);
      listenerWins.add(win);
    } catch {
      // Ventanas mínimas de pruebas o documentos ya destruidos.
    }
  }

  function removeFallbackOverlay() {
    overlay?.remove?.();
    overlay = null;
    detachFallbackListeners();
  }

  function clearCssHighlights() {
    for (const [doc, api] of cssDocs) {
      try {
        api.registry.delete(DICTIONARY_HIGHLIGHT_NAME);
      } catch {
        // El documento pudo destruirse al cambiar de sección.
      }
      void doc;
    }
    cssDocs.clear();
  }

  function clear() {
    clearCssHighlights();
    removeFallbackOverlay();
    active = null;
  }

  function ensureOverlay() {
    if (overlay?.isConnected) return overlay;
    const doc = topDocument;
    if (!doc?.body) return null;
    overlay = doc.createElement("div");
    overlay.className = OVERLAY_CLASS;
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 4;
    `;
    doc.body.appendChild(overlay);
    return overlay;
  }

  function redrawFallback() {
    if (!active?.range || !active?.doc) {
      overlay?.replaceChildren();
      return;
    }
    const rect = getRangeViewportRect(active.range, active.doc);
    if (!rect) return;
    const layer = ensureOverlay();
    if (!layer) return;
    layer.replaceChildren();
    const box = topDocument.createElement("div");
    box.className = RECT_CLASS;
    Object.assign(box.style, {
      position: "absolute",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      backgroundColor: HIGHLIGHT_COLOR,
      borderRadius: "2px",
      mixBlendMode: "multiply",
      pointerEvents: "none",
    });
    layer.appendChild(box);
  }

  function show(range, doc = null) {
    clear();
    if (!range) return false;
    const resolvedDoc =
      doc ||
      range.startContainer?.ownerDocument ||
      range.startContainer?.parentNode?.ownerDocument ||
      null;
    if (!resolvedDoc) return false;

    const api = getHighlightApi(resolvedDoc);
    if (api) {
      try {
        ensureHighlightStyle(resolvedDoc);
        const highlight = new api.HighlightCtor(range);
        api.registry.set(DICTIONARY_HIGHLIGHT_NAME, highlight);
        cssDocs.set(resolvedDoc, api);
        active = { range, doc: resolvedDoc, api, mode: "css" };
        return true;
      } catch {
        // Si la API falla con rangos de otro documento, se usa el overlay.
      }
    }

    active = { range, doc: resolvedDoc, api: null, mode: "overlay" };
    redrawFallback();
    attachFallbackListener(topDocument?.defaultView);
    attachFallbackListener(resolvedDoc.defaultView);
    return true;
  }

  return {
    show,
    clear,
    redraw: redrawFallback,
    getActive: () => (active ? { ...active } : null),
    destroy: clear,
  };
}

let sharedHighlighter = null;

function getSharedHighlighter() {
  if (!sharedHighlighter) sharedHighlighter = createDictionaryHighlighter();
  return sharedHighlighter;
}

export function showDictionaryHighlight(range, doc = null) {
  return getSharedHighlighter().show(range, doc);
}

export function clearDictionaryHighlight() {
  sharedHighlighter?.clear();
}
