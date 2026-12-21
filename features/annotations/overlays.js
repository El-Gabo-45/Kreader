/**
 * features/annotations/overlays.js - Overlays DOM para anotaciones de PDF.
 *
 * La geometría compartida se calcula en shared/annotations/geometry.js para
 * mantener el mismo resultado que los libros renderizados con foliate-js.
 */

import { getAnnotationBar } from "../../shared/annotations/geometry.js";

const ANNOTATION_CLASS = "annotation-overlay";

export function createOverlay(rect, ann) {
  const overlay = document.createElement("div");
  overlay.className = ANNOTATION_CLASS;

  overlay.style.cssText = buildOverlayStyle({
    tool: ann.tool,
    color: ann.color,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    thickness: ann.thickness,
  });

  return overlay;
}

function buildOverlayStyle({ tool, color, left, top, width, height, thickness }) {
  const bar = getAnnotationBar({ left, top, width, height }, { tool, thickness });
  if (!bar) return "";

  if (bar.tool === "highlight") {
    return `
      position:absolute;
      left:${bar.left}px;
      top:${bar.top}px;
      width:${bar.width}px;
      height:${bar.height}px;
      background-color:${color};
      mix-blend-mode:multiply;
      pointer-events:none;
      z-index:5;
    `;
  }

  return `
    position:absolute;
    left:${bar.left}px;
    top:${bar.top}px;
    width:${bar.width}px;
    height:${bar.height}px;
    background-color:${color};
    pointer-events:none;
    z-index:5;
  `;
}
