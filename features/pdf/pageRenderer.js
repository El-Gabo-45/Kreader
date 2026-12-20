/**
 * features/pdf/pageRenderer.js - Render de páginas PDF al canvas y textLayer.
 *
 * Responsabilidad única: renderizar una página específica en el canvas,
 * construir el textLayer y gestionar overlays de búsqueda.
 * Recibe pdfDoc explícitamente como parámetro (no depende de estado compartido).
 */

import { analyzeTextQuality } from "./textQualityAnalyzer.js";
import { repairTextLayerIfCorrupt } from "./ocr.js";

const MIN_SCALE = 0.5;
const MAX_SCALE = 4.0;
const SCALE_STEP = 0.25;

let scale = 1.5;
let rotation = 0;

const pageQualityMap = new Map();

export function setScale(s) {
  scale = Math.min(Math.max(s, MIN_SCALE), MAX_SCALE);
}
export function getScale() {
  return scale;
}
export function setRotation(r) {
  rotation = r;
}
export function getRotation() {
  return rotation;
}

export function zoomIn() {
  if (scale >= MAX_SCALE) return;
  scale = Math.min(scale + SCALE_STEP, MAX_SCALE);
}

export function zoomOut() {
  if (scale <= MIN_SCALE) return;
  scale = Math.max(scale - SCALE_STEP, MIN_SCALE);
}

export function rotateLeft() {
  rotation = (rotation - 90 + 360) % 360;
}

export function rotateRight() {
  rotation = (rotation + 90) % 360;
}

export function flip() {
  rotation = (rotation + 180) % 360;
}

export function getPageTextQuality(pageNumber) {
  return pageQualityMap.get(pageNumber) || null;
}

/**
 * Renderiza una página en el canvas y textLayer proporcionados.
 * Limpia overlays de búsqueda previos y selecciones de texto.
 * pdfDoc se pasa explícitamente para evitar acoplamiento por estado compartido.
 */
export async function renderPage({
  pageNumber,
  canvas,
  textLayer,
  viewer,
  pdfjsLib,
  pdfDoc,
  onPageRendered,
  animate = false,
}) {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale, rotation });

  // Limpiar overlays y selecciones previas
  textLayer.querySelectorAll(".search-overlay, .search-overlay--active").forEach((o) => o.remove());
  window.getSelection()?.removeAllRanges();

  // Animación opcional
  if (animate) {
    canvas.style.transition = "opacity 0.15s ease, transform 0.2s ease";
    canvas.style.opacity = "0";
    canvas.style.transform = "scale(0.95)";
  } else {
    canvas.style.transition = "opacity 0.2s ease";
    canvas.style.opacity = "0";
  }

  await new Promise((r) => setTimeout(r, animate ? 150 : 50));

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  viewer.style.width = viewport.width + "px";
  viewer.style.height = viewport.height + "px";
  viewer.style.setProperty("--scale-factor", scale);

  await page.render({
    canvasContext: canvas.getContext("2d"),
    viewport,
  }).promise;

  canvas.style.transform = "scale(1)";
  canvas.style.opacity = "1";
  canvas.style.pointerEvents = "none";

  // Construir textLayer
  const textContent = await page.getTextContent();
  textLayer.innerHTML = "";
  textLayer.style.width = viewport.width + "px";
  textLayer.style.height = viewport.height + "px";

  await pdfjsLib.renderTextLayer({
    textContentSource: textContent,
    container: textLayer,
    viewport,
  }).promise;

  // Analizar calidad del texto extraído sin IA
  const extractedText = textLayer.textContent || "";
  const quality = analyzeTextQuality(extractedText, textContent.items || []);
  pageQualityMap.set(pageNumber, quality);

  console.log(
    `[PDF] Página ${pageNumber}: calidad=${quality.score.toFixed(2)}, corrupto=${quality.isCorrupt}, texto="${extractedText.substring(0, 80)}"`,
  );

  // Si el texto está corrupto (fuentes con ToUnicode roto), reconstruir con OCR
  if (quality.isCorrupt) {
    console.log(`[PDF] Página ${pageNumber}: ejecutando OCR para reconstruir texto...`);
    const repaired = await repairTextLayerIfCorrupt({ textLayer, page, viewport });
    if (repaired) {
      pageQualityMap.set(pageNumber, { ...quality, ocrRepaired: true });
      console.log(`[PDF] Página ${pageNumber}: OCR completado`);
    } else {
      console.log(`[PDF] Página ${pageNumber}: OCR no se pudo ejecutar`);
    }
  } else {
    console.log(`[PDF] Página ${pageNumber}: texto legible, sin OCR necesario`);
  }

  if (onPageRendered) onPageRendered(pageNumber);
}
