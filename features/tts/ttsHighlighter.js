/**
 * Resaltado temporal del fragmento que se está leyendo en voz alta.
 *
 * Usa la CSS Custom Highlight API cuando el navegador la soporta (funciona
 * dentro de iframes y maquetación reflowable sin tocar el DOM del libro). Como
 * respaldo dibuja rectángulos fijos sobre las coordenadas de los Rangos.
 */

import { getRangeViewportRect } from "../../shared/annotations/selectionGeometry.js";

export const TTS_HIGHLIGHT_NAME = "kreader-tts";
const OVERLAY_CLASS = "kreader-tts-highlight-layer";
const RECT_CLASS = "kreader-tts-highlight-rect";
const STYLE_ATTR = "data-kreader-tts-highlight-style";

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
  style.textContent = `::highlight(${TTS_HIGHLIGHT_NAME}) { background-color: rgba(255, 214, 64, 0.58); color: inherit; }`;
  (doc.head || doc.documentElement)?.appendChild(style);
}

export function createTtsHighlighter({ document: topDocument = globalThis.document } = {}) {
  const cssDocs = new Map();
  const listenerWins = new Set();
  let fallbackRanges = [];
  let overlay = null;
  let active = [];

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
    fallbackRanges = [];
    detachFallbackListeners();
  }

  function clearCssHighlights() {
    for (const [doc, api] of cssDocs) {
      try {
        api.registry.delete(TTS_HIGHLIGHT_NAME);
      } catch {
        // El documento pudo ser destruido al cambiar de sección.
      }
      void doc;
    }
    cssDocs.clear();
  }

  function clear() {
    clearCssHighlights();
    removeFallbackOverlay();
    active = [];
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
    if (fallbackRanges.length === 0) {
      overlay?.replaceChildren();
      return;
    }
    const layer = ensureOverlay();
    if (!layer) return;
    layer.replaceChildren();
    for (const { range, doc } of fallbackRanges) {
      const rect = getRangeViewportRect(range, doc);
      if (!rect) continue;
      const pieces = collectClientRectPieces(range, doc, rect);
      for (const piece of pieces) {
        if (piece.width < 1 || piece.height < 1) continue;
        const box = topDocument.createElement("div");
        box.className = RECT_CLASS;
        Object.assign(box.style, {
          position: "absolute",
          left: `${piece.left}px`,
          top: `${piece.top}px`,
          width: `${piece.width}px`,
          height: `${piece.height}px`,
          backgroundColor: "rgba(255, 214, 64, 0.58)",
          borderRadius: "2px",
          mixBlendMode: "multiply",
          pointerEvents: "none",
        });
        layer.appendChild(box);
      }
    }
  }

  function collectClientRectPieces(range, doc, fallbackRect) {
    const offset = getDocOffset(doc);
    const pieces = [];
    try {
      const rects = Array.from(range.getClientRects?.() || []);
      for (const rect of rects) {
        if (!rect) continue;
        pieces.push({
          left: (Number(rect.left) || 0) + offset.x,
          top: (Number(rect.top) || 0) + offset.y,
          width: Number(rect.width) || 0,
          height: Number(rect.height) || 0,
        });
      }
    } catch {
      // Range sin layout: se usa el rect del viewport.
    }
    if (pieces.length > 0) return pieces;
    if (!fallbackRect) return [];
    return [
      {
        left: fallbackRect.left,
        top: fallbackRect.top,
        width: fallbackRect.width,
        height: fallbackRect.height,
      },
    ];
  }

  function getDocOffset(doc) {
    let x = 0;
    let y = 0;
    let currentDoc = doc;
    for (let depth = 0; depth < 4 && currentDoc; depth += 1) {
      let frame = null;
      try {
        frame = currentDoc.defaultView?.frameElement ?? null;
      } catch {
        frame = null;
      }
      if (!frame) break;
      const rect = frame.getBoundingClientRect?.();
      if (rect) {
        x += (Number(rect.left) || 0) + (frame.clientLeft || 0);
        y += (Number(rect.top) || 0) + (frame.clientTop || 0);
      }
      currentDoc = frame.ownerDocument;
    }
    return { x, y };
  }

  function show(entries = []) {
    clear();
    const list = (Array.isArray(entries) ? entries : [entries]).filter(
      (entry) => entry?.range && entry?.doc,
    );
    if (list.length === 0) return false;
    active = list;

    const byDoc = new Map();
    for (const entry of list) {
      const doc = entry.doc;
      if (!byDoc.has(doc)) byDoc.set(doc, []);
      byDoc.get(doc).push(entry.range);
    }

    const fallback = [];
    for (const [doc, ranges] of byDoc) {
      const api = getHighlightApi(doc);
      if (api) {
        try {
          ensureHighlightStyle(doc);
          const highlight = new api.HighlightCtor(...ranges);
          api.registry.set(TTS_HIGHLIGHT_NAME, highlight);
          cssDocs.set(doc, api);
          continue;
        } catch {
          // Si la API falla con rangos de otro documento, se usa el overlay.
        }
      }
      for (const range of ranges) fallback.push({ range, doc });
    }

    if (fallback.length > 0) {
      fallbackRanges = fallback;
      redrawFallback();
      attachFallbackListener(topDocument?.defaultView);
      for (const entry of fallback) attachFallbackListener(entry.doc?.defaultView);
    }
    return true;
  }

  return {
    show,
    clear,
    redraw: redrawFallback,
    getActive: () => active.slice(),
    destroy: clear,
  };
}
