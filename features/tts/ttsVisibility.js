/**
 * Utilidades para saber qué parte del documento está realmente visible en
 * pantalla. Se usan para que TTS no lea páginas anteriores en modo scroll ni
 * secciones completas de EPUB cuando solo se ve una página.
 */

const START_TO_END = 1;

function getDocument(scope) {
  if (scope?.document) return scope.document;
  if (scope?.defaultView?.document) return scope.defaultView.document;
  return typeof document !== "undefined" ? document : null;
}

function toPositivePage(value) {
  const page = Math.round(Number(value));
  return Number.isFinite(page) && page > 0 ? page : null;
}

function getRect(element) {
  if (!element || typeof element.getBoundingClientRect !== "function") return null;
  try {
    const rect = element.getBoundingClientRect();
    if (!rect) return null;
    const left = Number(rect.left) || 0;
    const top = Number(rect.top) || 0;
    const width = Number(rect.width) || 0;
    const height = Number(rect.height) || 0;
    const right = Number.isFinite(Number(rect.right)) ? Number(rect.right) : left + width;
    const bottom = Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : top + height;
    return { left, top, width, height, right, bottom };
  } catch {
    return null;
  }
}

/**
 * Devuelve la página PDF visible en modo scroll. Usa la geometría real de las
 * páginas dentro del visor y, si no está disponible (por ejemplo en tests o
 * antes del primer layout), recurre al valor del selector de página.
 */
export function getVisibleScrollPdfPage(scope = globalThis) {
  const doc = getDocument(scope);
  if (!doc) return null;

  const container = doc.getElementById?.("scroll-container");
  if (!container) return null;

  const wrappers = Array.from(container.querySelectorAll?.("[data-page]") || []);
  if (wrappers.length === 0) return null;

  const viewportElement = doc.querySelector?.(".pdfviewer") || container;
  const viewport = getRect(viewportElement);
  const hasViewport = viewport && viewport.width > 0 && viewport.height > 0;
  const win = doc.defaultView || scope;
  const fallbackWidth = Number(win?.innerWidth) || Number(doc.documentElement?.clientWidth) || 0;
  const fallbackHeight = Number(win?.innerHeight) || Number(doc.documentElement?.clientHeight) || 0;

  const viewLeft = hasViewport ? viewport.left : 0;
  const viewRight = hasViewport ? viewport.right : fallbackWidth || Infinity;
  const viewTop = hasViewport ? viewport.top : 0;
  const viewBottom = hasViewport ? viewport.bottom : fallbackHeight || Infinity;

  let bestPage = null;
  let bestArea = 0;

  for (const wrapper of wrappers) {
    const page = toPositivePage(wrapper?.dataset?.page);
    if (!page) continue;
    const rect = getRect(wrapper);
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;

    const visibleWidth = Math.max(
      0,
      Math.min(rect.right, viewRight) - Math.max(rect.left, viewLeft),
    );
    const visibleHeight = Math.max(
      0,
      Math.min(rect.bottom, viewBottom) - Math.max(rect.top, viewTop),
    );
    if (visibleWidth <= 0 || visibleHeight <= 0) continue;

    const area = visibleWidth * visibleHeight;
    if (area > bestArea || (area === bestArea && bestPage != null && page < bestPage)) {
      bestArea = area;
      bestPage = page;
    }
  }

  if (bestPage != null) return bestPage;

  const pageInput =
    doc.querySelector?.(".toolbar__input--page") || doc.getElementById?.("page-input");
  const inputPage = toPositivePage(pageInput?.value);
  return inputPage || null;
}

/** Página PDF actual, priorizando la página visible en modo scroll. */
export function resolvePdfPage(renderer, scope = globalThis) {
  const total = Number(renderer?.getPdfDoc?.()?.numPages ?? renderer?.totalPages);
  const current = toPositivePage(renderer?.getCurrentPage?.()) || 1;
  const visiblePage = getVisibleScrollPdfPage(scope);
  const page = visiblePage || current;
  if (Number.isFinite(total) && total > 0) {
    return Math.min(Math.max(page, 1), Math.round(total));
  }
  return Math.max(1, Math.round(page));
}

/** Rango DOM visible actual de un renderer EPUB, si está disponible. */
export function getVisibleRangeForRenderer(renderer) {
  if (!renderer) return null;

  const candidates = [];
  try {
    candidates.push(renderer.getVisibleRange?.());
  } catch {
    // El renderer puede no exponer la API en pruebas o tras destruirse.
  }
  try {
    candidates.push(renderer.getView?.()?.lastLocation?.range);
  } catch {
    // ignore
  }

  for (const range of candidates) {
    if (!range?.startContainer || !range?.endContainer) continue;
    if (range.startContainer.isConnected === false || range.endContainer.isConnected === false) {
      continue;
    }
    return range;
  }
  return null;
}

/** Devuelve un Range DOM de la selección si la API del navegador lo permite. */
export function getSelectionRange(selection) {
  if (!selection || selection.isCollapsed) return null;
  if (typeof selection.getRangeAt !== "function") return null;
  if (!Number.isFinite(Number(selection.rangeCount)) || Number(selection.rangeCount) <= 0) {
    return null;
  }
  try {
    const range = selection.getRangeAt(0);
    if (!range || range.collapsed) return null;
    return range;
  } catch {
    return null;
  }
}

/** true si dos rangos del mismo documento se solapan. */
export function rangesIntersect(a, b) {
  if (!a?.startContainer || !a?.endContainer || !b?.startContainer || !b?.endContainer) {
    return false;
  }
  const docA = a.startContainer.ownerDocument || null;
  const docB = b.startContainer.ownerDocument || null;
  if (docA && docB && docA !== docB) return false;
  try {
    return (
      a.compareBoundaryPoints(START_TO_END, b) >= 0 && b.compareBoundaryPoints(START_TO_END, a) >= 0
    );
  } catch {
    return false;
  }
}

function rangeIntersectsNode(range, node, doc) {
  if (!range || !node) return false;
  try {
    if (typeof range.intersectsNode === "function" && range.intersectsNode(node)) return true;
  } catch {
    // Algunos entornos no implementan intersectsNode.
  }
  if (node.contains?.(range.commonAncestorContainer)) return true;
  if (node.contains?.(range.startContainer)) return true;
  if (node.contains?.(range.endContainer)) return true;
  if (doc?.createRange && range.startContainer?.ownerDocument === doc) {
    try {
      const nodeRange = doc.createRange();
      nodeRange.selectNodeContents(node);
      return rangesIntersect(range, nodeRange);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Comprueba que una selección pertenezca a la página visible del PDF o a la
 * página visible del EPUB. Si el renderer no expone esa información, no
 * descarta la selección.
 */
export function isSelectionVisibleForRenderer(renderer, range, scope = globalThis) {
  if (!renderer || !range?.startContainer || !range?.endContainer) return true;

  const isEpub =
    renderer.type === "epub" ||
    (renderer.type !== "pdf" &&
      (typeof renderer.getVisibleRange === "function" || typeof renderer.getView === "function"));
  if (isEpub) {
    const visibleRange = getVisibleRangeForRenderer(renderer);
    if (!visibleRange) return true;
    return rangesIntersect(visibleRange, range);
  }

  const doc = range.startContainer.ownerDocument || getDocument(scope);
  if (!doc) return true;

  const scrollContainer = doc.getElementById?.("scroll-container");
  if (scrollContainer) {
    const page = getVisibleScrollPdfPage(scope);
    const wrapper = page ? scrollContainer.querySelector?.(`[data-page="${page}"]`) : null;
    if (wrapper) return rangeIntersectsNode(range, wrapper, doc);
  }

  const layer =
    doc.querySelector?.("#viewer .textLayer") ||
    doc.getElementById?.("text-layer") ||
    doc.querySelector?.("#text-layer");
  if (!layer) return true;
  return rangeIntersectsNode(range, layer, doc);
}
