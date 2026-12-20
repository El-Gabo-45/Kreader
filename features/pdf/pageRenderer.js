import { analyzeTextQuality } from "./textQualityAnalyzer.js";
import { applyCachedOCR, repairTextLayerIfCorrupt } from "./ocr.js";

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;

let scale = 1.5;
let rotation = 0;
let generation = 0;
let activeTask = null;
const pageQuality = new Map();

export function setScale(value) {
  scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, value));
}
export function getScale() {
  return scale;
}
export function setRotation(value) {
  rotation = ((Number(value) % 360) + 360) % 360;
}
export function getRotation() {
  return rotation;
}
export function zoomIn() {
  setScale(scale + SCALE_STEP);
}
export function zoomOut() {
  setScale(scale - SCALE_STEP);
}
export function rotateLeft() {
  setRotation(rotation - 90);
}
export function rotateRight() {
  setRotation(rotation + 90);
}
export function flip() {
  setRotation(rotation + 180);
}
export function getPageTextQuality(page) {
  return pageQuality.get(page) || null;
}

function isCancelled(error) {
  return ["RenderingCancelledException", "AbortException", "AbortError"].includes(error?.name);
}

function renderTextLayer(pdfjsLib, content, container, viewport) {
  return pdfjsLib.renderTextLayer({
    textContentSource: content,
    container,
    viewport,
  }).promise;
}

/**
 * Renderiza la página primero; el OCR automático corre en segundo plano para
 * no bloquear navegación, zoom o rotación mientras se descarga Tesseract.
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
  const token = ++generation;
  try {
    activeTask?.cancel?.();
  } catch {
    // PDF.js puede terminar el render entre la comprobación y cancel().
  }
  activeTask = null;

  const page = await pdfDoc.getPage(pageNumber);
  if (token !== generation) return false;
  const pageRotation = ((Number(page.rotate || 0) + rotation) % 360 + 360) % 360;
  const viewport = page.getViewport({ scale, rotation: pageRotation });

  textLayer.querySelectorAll(".search-overlay, .search-overlay--active")
    .forEach((overlay) => overlay.remove());
  window.getSelection?.()?.removeAllRanges();

  canvas.style.transition = animate
    ? "opacity 0.15s ease, transform 0.2s ease"
    : "opacity 0.2s ease";
  canvas.style.opacity = "0";
  if (animate) canvas.style.transform = "scale(0.95)";

  await new Promise((resolve) => setTimeout(resolve, animate ? 150 : 50));
  if (token !== generation) return false;

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  viewer.style.width = `${viewport.width}px`;
  viewer.style.height = `${viewport.height}px`;
  viewer.style.setProperty("--scale-factor", scale);

  activeTask = page.render({ canvasContext: canvas.getContext("2d"), viewport });
  try {
    await activeTask.promise;
  } catch (error) {
    if (isCancelled(error) || token !== generation) return false;
    throw error;
  } finally {
    if (token === generation) activeTask = null;
  }
  if (token !== generation) return false;

  canvas.style.transform = "scale(1)";
  canvas.style.opacity = "1";
  canvas.style.pointerEvents = "none";

  const content = await page.getTextContent();
  if (token !== generation) return false;
  textLayer.replaceChildren();
  textLayer.style.width = `${viewport.width}px`;
  textLayer.style.height = `${viewport.height}px`;
  await renderTextLayer(pdfjsLib, content, textLayer, viewport);
  if (token !== generation) return false;

  textLayer.dataset.pageNumber = String(pageNumber);
  const cached = applyCachedOCR({ page, textLayer, viewport });
  const extracted = textLayer.textContent || "";
  const quality = analyzeTextQuality(extracted, content.items || []);

  if (cached) {
    pageQuality.set(pageNumber, {
      ...quality,
      ocrRepaired: true,
      ocrWordCount: textLayer.querySelectorAll("[data-ocr-word]").length,
    });
  } else {
    pageQuality.set(pageNumber, quality);
    if (quality.isCorrupt) {
      console.info(`[PDF] Página ${pageNumber}: capa de texto dañada; OCR en segundo plano.`);
      repairTextLayerIfCorrupt({
        textLayer,
        page,
        viewport,
        isCurrent: () => token === generation && textLayer.isConnected,
      }).then((result) => {
        if (token !== generation || !result.repaired) return;
        const repairedQuality = analyzeTextQuality(textLayer.textContent || "", content.items || []);
        pageQuality.set(pageNumber, {
          ...repairedQuality,
          ocrRepaired: true,
          ocrWordCount: result.wordCount,
        });
        console.info(`[OCR] Página ${pageNumber}: ${result.wordCount} palabras reconstruidas.`);
        onPageRendered?.(pageNumber);
      }).catch((error) => {
        if (token !== generation) return;
        pageQuality.set(pageNumber, { ...quality, ocrError: error.message });
        console.error(`[OCR] Falló la reparación de la página ${pageNumber}:`, error);
      });
    }
  }

  if (token !== generation) return false;
  onPageRendered?.(pageNumber);
  return true;
}

/** OCR manual para la página actual o para una página ya renderizada en scroll. */
export async function runOCRForPage({
  pageNumber,
  pdfDoc,
  canvas,
  textLayer,
  onPageRendered,
  languages,
  onProgress,
}) {
  const page = await pdfDoc.getPage(pageNumber);
  const scroll = document.getElementById("scroll-container");
  const wrapper = scroll?.querySelector(`[data-page="${pageNumber}"]`);
  const scrollCanvas = wrapper?.querySelector("canvas");
  const scrollLayer = wrapper?.querySelector(".textLayer");
  const inScroll = Boolean(scrollCanvas && scrollLayer);
  if (scroll && !inScroll) {
    throw new Error("Desplázate hasta esa página para que esté renderizada y vuelve a pulsar OCR.");
  }

  const targetCanvas = inScroll ? scrollCanvas : canvas;
  const targetLayer = inScroll ? scrollLayer : textLayer;
  if (!targetCanvas || !targetLayer) throw new Error("No se encontró la capa de texto.");
  if (Number(targetLayer.dataset.pageNumber) !== Number(pageNumber)) {
    throw new Error("La página aún se está renderizando. Espera un momento y vuelve a pulsar OCR.");
  }

  const pageRotation = inScroll
    ? Number(page.rotate || 0)
    : ((Number(page.rotate || 0) + rotation) % 360 + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
  const measuredScale = inScroll && targetCanvas.width
    ? targetCanvas.width / baseViewport.width
    : scale;
  const viewport = page.getViewport({ scale: measuredScale, rotation: pageRotation });
  const token = generation;
  const renderToken = wrapper?.dataset.renderToken;

  const result = await repairTextLayerIfCorrupt({
    textLayer: targetLayer,
    page,
    viewport,
    force: true,
    languages,
    onProgress,
    isCurrent: () =>
      targetLayer.isConnected &&
      (inScroll
        ? wrapper.dataset.renderToken === renderToken && wrapper.contains(targetLayer)
        : token === generation),
  });

  if (result.repaired) {
    pageQuality.set(pageNumber, {
      ...analyzeTextQuality(targetLayer.textContent || ""),
      ocrRepaired: true,
      ocrWordCount: result.wordCount,
    });
    onPageRendered?.(pageNumber);
  }
  return result;
}
