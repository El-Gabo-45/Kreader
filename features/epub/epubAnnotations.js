import { viewerState, getColor } from "../../shared/state/viewerState.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const ANNOTATION_TOOLS = new Set(["highlight", "underline"]);

function createSvgElement(tag) {
  return document.createElementNS(SVG_NS, tag);
}

function getThickness(tool) {
  return viewerState.thickness?.[tool] ?? (tool === "underline" ? 2 : 10);
}

export function drawHighlight(rects, options = {}) {
  const { color = "#ffff00", thickness = 10 } = options;
  const group = createSvgElement("g");
  group.style.mixBlendMode = "multiply";
  group.style.opacity = "0.45";
  const factor = Math.max(0.1, Number(thickness) || 10) / 10;

  for (const rect of rects || []) {
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    const height = rect.height * factor;
    const el = createSvgElement("rect");
    el.setAttribute("x", rect.left);
    el.setAttribute("y", rect.top + rect.height - height);
    el.setAttribute("width", rect.width);
    el.setAttribute("height", height);
    el.setAttribute("fill", color);
    group.append(el);
  }
  return group;
}

export function drawUnderline(rects, options = {}) {
  const { color = "#000000", thickness = 2 } = options;
  const group = createSvgElement("g");
  const stroke = Math.max(0.5, Number(thickness) || 2);

  for (const rect of rects || []) {
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    const el = createSvgElement("rect");
    el.setAttribute("x", rect.left);
    el.setAttribute("y", rect.top + rect.height - stroke);
    el.setAttribute("width", rect.width);
    el.setAttribute("height", stroke);
    el.setAttribute("fill", color);
    group.append(el);
  }
  return group;
}

function resolveDocumentIndex(doc, view) {
  const contents = view.renderer?.getContents?.() ?? [];
  const match = contents.find((entry) => entry?.doc === doc && typeof entry.index === "number");
  if (match) return match.index;
  return null;
}

function createFixedOverlay(doc) {
  const existing = doc.getElementById?.("kreader-epub-annotations");
  if (existing) return existing;
  const overlay = doc.createElement("div");
  overlay.id = "kreader-epub-annotations";
  Object.assign(overlay.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "100%",
    height: "100%",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: "2147483647",
  });
  (doc.body || doc.documentElement).appendChild(overlay);
  return overlay;
}

function buildFixedRectStyle(rect, annotation, doc) {
  const scrollX = doc?.defaultView?.scrollX ?? doc?.documentElement?.scrollLeft ?? 0;
  const scrollY = doc?.defaultView?.scrollY ?? doc?.documentElement?.scrollTop ?? 0;
  const left = rect.left + scrollX;
  const top = rect.top + scrollY;

  if (annotation.tool === "highlight") {
    const factor = Math.max(0.1, Number(annotation.thickness) || 10) / 10;
    const height = rect.height * factor;
    return {
      left,
      top: top + rect.height - height,
      width: rect.width,
      height,
      backgroundColor: annotation.color,
      mixBlendMode: "multiply",
      opacity: "0.45",
    };
  }

  const stroke = Math.max(0.5, Number(annotation.thickness) || 2);
  return {
    left,
    top: top + rect.height - stroke,
    width: rect.width,
    height: stroke,
    backgroundColor: annotation.color,
  };
}

function resolveRangeForAnnotation(view, annotation, doc) {
  try {
    const resolved = view.resolveNavigation(annotation.cfi);
    const anchor = resolved?.anchor;
    const range = typeof anchor === "function" ? anchor(doc) : anchor;
    if (range && typeof range.getClientRects === "function") return range;
  } catch {
    // Una anotación con CFI inválido simplemente no se dibuja.
  }
  return null;
}

function paintFixedAnnotations(doc, index, annotations, view) {
  if (!doc || !doc.createElement) return;
  const overlay = createFixedOverlay(doc);
  overlay.replaceChildren();

  for (const annotation of annotations.values()) {
    if (annotation.index !== index) continue;
    const range = resolveRangeForAnnotation(view, annotation, doc);
    if (!range) continue;
    for (const rect of range.getClientRects()) {
      if (!rect || rect.width < 1 || rect.height < 1) continue;
      const el = doc.createElement("div");
      const style = buildFixedRectStyle(rect, annotation, doc);
      Object.assign(el.style, {
        position: "absolute",
        left: `${style.left}px`,
        top: `${style.top}px`,
        width: `${style.width}px`,
        height: `${style.height}px`,
        backgroundColor: style.backgroundColor,
        mixBlendMode: style.mixBlendMode || "normal",
        opacity: style.opacity || "1",
        pointerEvents: "none",
      });
      overlay.appendChild(el);
    }
  }
}

/**
 * Gestiona las anotaciones (resaltado/subrayado) de libros renderizados con
 * foliate-js. Usa el Overlayer nativo para libros reflowables y una capa
 * absoluta dentro del iframe para libros de maquetación fija.
 */
export function setupEpubAnnotations({ view }) {
  const annotations = new Map();
  const docsByIndex = new Map();
  const attachedDocs = new Map();
  let destroyed = false;
  let refreshScheduled = false;

  function attachDocument(doc, index) {
    if (!doc) return;
    if (typeof index === "number") docsByIndex.set(index, doc);
    if (attachedDocs.has(doc)) return;

    const handleSelectionEnd = () => {
      if (destroyed) return;
      const tool = viewerState.tool;
      if (!ANNOTATION_TOOLS.has(tool)) return;

      const selection = doc.getSelection?.() ?? doc.defaultView?.getSelection?.();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      if (!range || range.collapsed) return;

      const sectionIndex = typeof index === "number" ? index : resolveDocumentIndex(doc, view);
      if (typeof sectionIndex !== "number") return;

      let cfi;
      try {
        cfi = view.getCFI(sectionIndex, range);
      } catch (error) {
        console.warn("No se pudo serializar la selección del libro:", error);
        return;
      }
      if (!cfi) return;

      const annotation = {
        tool,
        color: getColor(),
        thickness: getThickness(tool),
        cfi,
        index: sectionIndex,
        excerpt: range.toString().slice(0, 200),
      };
      annotations.set(cfi, annotation);
      selection.removeAllRanges?.();

      if (view.isFixedLayout) {
        paintFixedAnnotations(doc, sectionIndex, annotations, view);
      } else {
        applyReflowAnnotation(annotation);
      }
    };

    const docIndex = index ?? resolveDocumentIndex(doc, view);
    if (typeof docIndex === "number") docsByIndex.set(docIndex, doc);
    doc.addEventListener("mouseup", handleSelectionEnd);
    doc.addEventListener("touchend", handleSelectionEnd);
    attachedDocs.set(doc, handleSelectionEnd);
  }

  function applyReflowAnnotation(annotation) {
    if (destroyed) return;
    try {
      const result = view.addAnnotation({ value: annotation.cfi });
      result?.catch?.((error) => {
        console.warn("No se pudo renderizar la anotación del libro:", error);
      });
    } catch (error) {
      console.warn("No se pudo renderizar la anotación del libro:", error);
    }
  }

  function refreshAnnotations() {
    if (destroyed) return;
    if (view.isFixedLayout) {
      for (const [index, doc] of docsByIndex) {
        paintFixedAnnotations(doc, index, annotations, view);
      }
      return;
    }
    const currentIndex = resolveDocumentIndex(view.renderer?.getContents?.()?.[0]?.doc, view);
    for (const annotation of annotations.values()) {
      if (typeof currentIndex === "number" && annotation.index !== currentIndex) continue;
      applyReflowAnnotation(annotation);
    }
  }

  function scheduleRefresh() {
    if (destroyed || refreshScheduled) return;
    refreshScheduled = true;
    queueMicrotask(() => {
      refreshScheduled = false;
      refreshAnnotations();
    });
  }

  function handleRendererLoad(event) {
    const detail = event?.detail || {};
    const doc = detail.doc;
    const index = typeof detail.index === "number" ? detail.index : undefined;
    if (!doc) return;
    attachDocument(doc, index);
    if (view.isFixedLayout && typeof index === "number") {
      paintFixedAnnotations(doc, index, annotations, view);
    }
  }

  function handleDrawAnnotation(event) {
    const { annotation, draw } = event?.detail || {};
    if (!annotation || typeof draw !== "function") return;
    const stored = annotations.get(annotation.value);
    if (!stored) return;
    const drawFn = stored.tool === "underline" ? drawUnderline : drawHighlight;
    draw(drawFn, {
      color: stored.color,
      thickness: stored.thickness,
    });
  }

  function handleRelocate() {
    scheduleRefresh();
  }

  const renderer = view.renderer;
  renderer?.addEventListener("load", handleRendererLoad);
  view.addEventListener("draw-annotation", handleDrawAnnotation);
  view.addEventListener("relocate", handleRelocate);
  view.addEventListener("create-overlay", scheduleRefresh);

  // Si el documento ya tenía contenido cargado antes de configurar listeners.
  for (const [index, doc] of docsByIndex) attachDocument(doc, index);

  return {
    annotations,
    refresh: refreshAnnotations,
    destroy() {
      destroyed = true;
      renderer?.removeEventListener("load", handleRendererLoad);
      view.removeEventListener("draw-annotation", handleDrawAnnotation);
      view.removeEventListener("relocate", handleRelocate);
      view.removeEventListener("create-overlay", scheduleRefresh);
      for (const [doc, handler] of attachedDocs) {
        doc.removeEventListener("mouseup", handler);
        doc.removeEventListener("touchend", handler);
      }
      attachedDocs.clear();
      docsByIndex.clear();
      annotations.clear();
    },
  };
}
