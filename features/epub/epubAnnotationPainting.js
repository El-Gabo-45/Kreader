/**
 * Dibujo SVG y capa fija de anotaciones para el renderizador EPUB.
 */

import { viewerState } from "../../shared/state/viewerState.js";
import { getAnnotationBar } from "../../shared/annotations/geometry.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function createSvgElement(tag) {
  return document.createElementNS(SVG_NS, tag);
}


export function getThickness(tool) {
  return viewerState.thickness?.[tool] ?? (tool === "underline" ? 2 : 10);
}


function createSvgBarRect(tool, rect, thickness, color) {
  const bar = getAnnotationBar(rect, { tool, thickness });
  if (!bar) return null;
  const el = createSvgElement("rect");
  el.setAttribute("x", bar.left);
  el.setAttribute("y", bar.top);
  el.setAttribute("width", bar.width);
  el.setAttribute("height", bar.height);
  el.setAttribute("fill", color);
  return el;
}


export function drawHighlight(rects, options = {}) {
  const { color = "#ffff00", thickness = 10 } = options;
  const group = createSvgElement("g");
  group.style.opacity = "0.45";

  for (const rect of rects || []) {
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    const el = createSvgBarRect("highlight", rect, thickness, color);
    if (el) group.append(el);
  }
  return group;
}


export function drawUnderline(rects, options = {}) {
  const { color = "#000000", thickness = 2 } = options;
  const group = createSvgElement("g");

  for (const rect of rects || []) {
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    const el = createSvgBarRect("underline", rect, thickness, color);
    if (el) group.append(el);
  }
  return group;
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
  const bar = getAnnotationBar(rect, annotation);
  if (!bar) return null;

  const style = {
    left: bar.left + scrollX,
    top: bar.top + scrollY,
    width: bar.width,
    height: bar.height,
    backgroundColor: annotation.color,
  };

  if (bar.tool === "highlight") {
    style.mixBlendMode = "multiply";
    style.opacity = "0.45";
  }
  return style;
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


export function paintFixedAnnotations(doc, index, annotations, view) {
  if (!doc || !doc.createElement) return;
  const overlay = createFixedOverlay(doc);
  overlay.replaceChildren();

  for (const annotation of annotations.values()) {
    if (annotation.index !== index) continue;
    const range = resolveRangeForAnnotation(view, annotation, doc);
    if (!range) continue;
    for (const rect of range.getClientRects()) {
      if (!rect || rect.width < 1 || rect.height < 1) continue;
      const style = buildFixedRectStyle(rect, annotation, doc);
      if (!style) continue;
      const el = doc.createElement("div");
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

