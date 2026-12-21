/**
 * shared/annotations/geometry.js - Geometría y utilidades comunes de anotaciones.
 *
 * Centraliza el cálculo de las barras de resaltado/subrayado para que PDF y
 * libros (foliate-js) dibujen exactamente la misma geometría.
 */

export const ANNOTATION_TOOLS = new Set(["highlight", "underline"]);

export const HIGHLIGHT_DEFAULT_THICKNESS = 10;
export const UNDERLINE_DEFAULT_THICKNESS = 2;

export function createAnnotationId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Calcula el rectángulo final de la barra de una anotación a partir del rect
 * del texto y la herramienta/grosor guardados en la anotación.
 *
 * @param {{left:number, top:number, width:number, height:number}} rect
 * @param {{tool?:string, thickness?:number}} annotation
 * @returns {{tool:string, left:number, top:number, width:number, height:number}|null}
 */
export function getAnnotationBar(rect, annotation = {}) {
  if (!rect) return null;
  const tool = annotation.tool;

  if (tool === "highlight") {
    const thickness = Math.max(0.1, Number(annotation.thickness) || HIGHLIGHT_DEFAULT_THICKNESS);
    const height = rect.height * (thickness / HIGHLIGHT_DEFAULT_THICKNESS);
    return {
      tool,
      left: rect.left,
      top: rect.top + rect.height - height,
      width: rect.width,
      height,
    };
  }

  if (tool === "underline") {
    const stroke = Math.max(0.5, Number(annotation.thickness) || UNDERLINE_DEFAULT_THICKNESS);
    return {
      tool,
      left: rect.left,
      top: rect.top + rect.height - stroke,
      width: rect.width,
      height: stroke,
    };
  }

  return null;
}
