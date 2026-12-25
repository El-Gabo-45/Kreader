import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inlineHtmlPartials } from "../scripts/htmlPartials.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Devuelve index.html con sus parciales HTML ya expandidos. */
export function readIndexHtml(root = ROOT) {
  const filePath = path.join(root, "index.html");
  return inlineHtmlPartials(readFileSync(filePath, "utf8"), {
    baseDir: path.dirname(filePath),
    rootDir: root,
  });
}

/* Helpers para construir fixtures de DOM reutilizables en los tests */

export function makeDocument(html) {
  document.documentElement.innerHTML = html;
  return document;
}

// Crea un <span> del textLayer con un nodo de texto hijo (como pdf.js lo genera)
export function makeSpan(text, container) {
  const span = document.createElement("span");
  const textNode = document.createTextNode(text);
  span.appendChild(textNode);
  if (container) container.appendChild(span);
  return span;
}

// Crea un textLayer con varios spans
export function makeTextLayer(spans = ["Hola mundo prueba"], parent) {
  const layer = document.createElement("div");
  layer.className = "textLayer";
  layer.style.position = "relative";
  layer.style.width = "800px";
  layer.style.height = "1000px";
  spans.forEach((t) => makeSpan(t, layer));
  if (parent) parent.appendChild(layer);
  return layer;
}

// Crea un contenedor viewer típico
export function makeViewer({ _withPageWrapper = false } = {}) {
  const viewer = document.createElement("div");
  viewer.id = "viewer";
  viewer.className = "pdfviewer__container";
  const canvas = document.createElement("canvas");
  canvas.id = "pdf-canvas";
  viewer.appendChild(canvas);
  const textLayer = document.createElement("div");
  textLayer.id = "text-layer";
  textLayer.className = "textLayer";
  viewer.appendChild(textLayer);
  document.body.appendChild(viewer);
  return { viewer, canvas, textLayer };
}

// Crea toolbar mínima con botones/inputs usados por los controllers
export function makeToolbar(html = "") {
  const toolbar = document.createElement("nav");
  toolbar.className = "toolbar";
  toolbar.innerHTML = html;
  document.body.appendChild(toolbar);
  return toolbar;
}

// Crea un input numérico simulado (value blur etc.)
export function makeInput(value = "") {
  const input = document.createElement("input");
  input.value = value;
  return input;
}

// Limpia fixtures entre tests
export function cleanup() {
  document.body.innerHTML = "";
  // Reset de estados globales importados
}

const CSS_IMPORT_RE = /@import\s+["']([^"']+)["'];?/g;

/** Devuelve un archivo CSS con sus @import locales expandidos. */
export function readCssWithImports(relativePath, root = ROOT) {
  const expand = (filePath, depth = 0) => {
    if (depth > 12) throw new Error("Demasiados niveles de @import CSS.");
    const source = readFileSync(filePath, "utf8");
    const baseDir = path.dirname(filePath);
    return source.replace(CSS_IMPORT_RE, (match, reference) => {
      if (!reference.startsWith(".")) return match;
      return expand(path.resolve(baseDir, reference), depth + 1);
    });
  };
  const filePath = path.isAbsolute(relativePath)
    ? relativePath
    : path.join(root, relativePath);
  return expand(filePath);
}
