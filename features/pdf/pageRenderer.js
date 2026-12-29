import { getPdfDoc } from "./document.js";

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;

let scale = 1.5;
let rotation = 0;
const renderStates = new WeakMap();
const fallbackRenderState = { generation: 0, activeTask: null, quality: new Map() };
let activeQualityCanvas = null;

function getRenderState(canvas) {
  if (!canvas || (typeof canvas !== "object" && typeof canvas !== "function")) {
    return fallbackRenderState;
  }
  let state = renderStates.get(canvas);
  if (!state) {
    state = { generation: 0, activeTask: null, quality: new Map() };
    renderStates.set(canvas, state);
  }
  return state;
}

/** Cancela únicamente el trabajo asociado a una superficie concreta. */
export function cancelRender(canvas) {
  const state = getRenderState(canvas);
  state.generation += 1;
  try {
    state.activeTask?.cancel?.();
  } catch {
    // PDF.js puede haber completado el trabajo justo antes de cancelarlo.
  }
  state.activeTask = null;
}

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
export function setActivePageQualityCanvas(canvas) {
  activeQualityCanvas = canvas ?? null;
}

export function transferPageQuality(sourceCanvas, targetCanvas) {
  if (!sourceCanvas || !targetCanvas || sourceCanvas === targetCanvas) return;
  const sourceState = getRenderState(sourceCanvas);
  const targetState = getRenderState(targetCanvas);
  targetState.quality = new Map(sourceState.quality);
}

export function getPageTextQuality(page, canvas = activeQualityCanvas) {
  return getRenderState(canvas).quality.get(page) || null;
}

function isCancelled(error) {
  return ["RenderingCancelledException", "AbortException", "AbortError"].includes(error?.name);
}

/**
 * Implementación ligera de renderTextLayer (no exportada por pdf.js 6.x core).
 * Crea spans posicionados absolutamente para cada fragmento de texto embebido.
 *
 * Lightweight implementation of renderTextLayer (not exported by pdf.js 6.x core).
 * Creates absolutely positioned spans for each embedded text fragment.
 */
export function renderTextLayer({ textContentSource, container, viewport }) {
  const fragment = document.createDocumentFragment();

  for (const item of textContentSource.items) {
    if (!item || !item.str) continue;

    const span = document.createElement("span");
    span.textContent = item.str;
    span.className = "textLayer__word";

    const [ta, _tb, _tc, td, te, tf] = item.transform || [1, 0, 0, 1, 0, 0];
    const [va, _vb, vc, vd, ve, vf] = viewport.transform || [1, 0, 0, 1, 0, 0];

    // Convertir origen del texto al espacio de pantalla usando el transform del viewport
    // Convert text origin to screen space using the viewport transform
    const x = va * te + vc * tf + ve;
    const y = _vb * te + vd * tf + vf;

    // Escala del texto combinando el transform del item con el del viewport
    // Text scale combining the item transform with the viewport transform
    const scaleX = va * ta;
    const scaleY = vd * td;

    span.style.position = "absolute";
    span.style.left = `${x}px`;
    span.style.top = `${y}px`;
    span.style.transformOrigin = "0 0";
    span.style.transform = `matrix(${scaleX}, 0, 0, ${scaleY}, 0, 0)`;
    span.style.whiteSpace = "pre";
    span.style.fontSize = "1px";
    span.style.lineHeight = "1";
    span.style.userSelect = "text";
    span.style.webkitUserSelect = "text";
    span.style.pointerEvents = "auto";

    fragment.appendChild(span);
  }

  container.appendChild(fragment);
  return Promise.resolve();
}

/**
 * Renderiza una página PDF al canvas y construye el text layer nativo.
 * Sin OCR automático: el texto seleccionable viene directamente de PDF.js.
 *
 * Renders a PDF page to the canvas and builds the native text layer.
 * Without automatic OCR: selectable text comes directly from PDF.js.
 */
export async function renderPage({
  pageNumber,
  canvas,
  textLayer,
  viewer,
  pdfDoc,
  onPageRendered,
  animate = false,
  renderScale = scale,
  renderRotation = rotation,
}) {
  // Cada superficie tiene su propio token y RenderTask. Preparar un PDF fuera
  // de pantalla no debe cancelar ni dejar a medias el documento visible.
  const renderState = getRenderState(canvas);
  const token = ++renderState.generation;
  try {
    renderState.activeTask?.cancel?.();
  } catch {
    // PDF.js puede terminar el render entre la comprobación y cancel().
    // PDF.js may finish the render between the check and cancel().
  }
  renderState.activeTask = null;

  const page = await pdfDoc.getPage(pageNumber);
  if (token !== renderState.generation) return false;
  const pageRotation = (((Number(page.rotate || 0) + renderRotation) % 360) + 360) % 360;
  const viewport = page.getViewport({ scale: renderScale, rotation: pageRotation });

  textLayer
    .querySelectorAll(".search-overlay, .search-overlay--active")
    .forEach((overlay) => overlay.remove());
  if (canvas === activeQualityCanvas) {
    window.getSelection?.()?.removeAllRanges();
  }

  canvas.style.transition = animate
    ? "opacity 0.15s ease, transform 0.2s ease"
    : "opacity 0.2s ease";
  canvas.style.opacity = "0";
  if (animate) canvas.style.transform = "scale(0.95)";

  await new Promise((resolve) => setTimeout(resolve, animate ? 150 : 50));
  if (token !== renderState.generation) return false;

  try {
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    viewer.style.width = `${viewport.width}px`;
    viewer.style.height = `${viewport.height}px`;
    viewer.style.setProperty("--scale-factor", renderScale);

    const renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport });
    renderState.activeTask = renderTask;
    try {
      await renderTask.promise;
    } catch (error) {
      if (isCancelled(error) || token !== renderState.generation) return false;
      throw error;
    } finally {
      if (token === renderState.generation) renderState.activeTask = null;
    }
    if (token !== renderState.generation) return false;

    canvas.style.transform = "scale(1)";
    canvas.style.opacity = "1";
    canvas.style.pointerEvents = "none";

    const content = await page.getTextContent();
    if (token !== renderState.generation) return false;
    textLayer.replaceChildren();
    textLayer.style.width = `${viewport.width}px`;
    textLayer.style.height = `${viewport.height}px`;

    await renderTextLayer({
      textContentSource: content,
      container: textLayer,
      viewport,
    });
    if (token !== renderState.generation) return false;

    textLayer.dataset.pageNumber = String(pageNumber);
    const { applyCachedOCR } = await import("./ocr.js");
    const appliedCachedOCR = applyCachedOCR({ page, pageNumber, textLayer, viewport });

    const extracted = textLayer.textContent || "";
    renderState.quality.set(pageNumber, {
      score: 1,
      isCorrupt: false,
      ocrRepaired: Boolean(appliedCachedOCR),
      wordCount: extracted.split(/\s+/).filter(Boolean).length,
    });

    if (token !== renderState.generation) return false;
    onPageRendered?.(pageNumber);
    return true;
  } finally {
    if (token === renderState.generation) {
      canvas.style.opacity = "1";
      canvas.style.transform = "scale(1)";
      canvas.style.pointerEvents = "none";
    }
  }
}

async function applyCachedOCRToLivePage({ page, pageNumber, canvas, textLayer }) {
  if (!page) return false;
  const { applyCachedOCR } = await import("./ocr.js");
  const scroll = document.getElementById("scroll-container");

  if (scroll) {
    const wrapper = scroll.querySelector(`[data-page="${pageNumber}"]`);
    const liveCanvas = wrapper?.querySelector("canvas");
    const liveLayer = wrapper?.querySelector(".textLayer");
    if (!liveCanvas || !liveLayer) return false;
    if (Number(liveLayer.dataset.pageNumber) !== Number(pageNumber)) return false;
    const pageRotation = Number(page.rotate || 0);
    const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
    const measuredScale = liveCanvas.width ? liveCanvas.width / baseViewport.width : scale;
    const viewport = page.getViewport({ scale: measuredScale, rotation: pageRotation });
    return applyCachedOCR({ page, pageNumber, textLayer: liveLayer, viewport });
  }

  if (!textLayer || Number(textLayer.dataset.pageNumber) !== Number(pageNumber)) return false;
  const pageRotation = (((Number(page.rotate || 0) + rotation) % 360) + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
  const measuredScale = canvas?.width ? canvas.width / baseViewport.width : scale;
  const viewport = page.getViewport({ scale: measuredScale, rotation: pageRotation });
  return applyCachedOCR({ page, pageNumber, textLayer, viewport });
}

/** OCR manual bajo demanda para una página ya renderizada.
 *  OCR on-demand for a page that has already been rendered.
 *
 * Con `background: true` también puede anticipar páginas aún no renderizadas:
 * el resultado queda en la caché de la página y se proyecta cuando se muestre.
 */
export async function runOCRForPage({
  pageNumber,
  pdfDoc,
  canvas,
  textLayer,
  onPageRendered,
  onProgress,
  background = false,
}) {
  const renderState = getRenderState(canvas);
  const expectedGeneration = renderState.generation;
  const page = await pdfDoc.getPage(pageNumber);
  const scroll = document.getElementById("scroll-container");
  const scrollMode = Boolean(scroll);
  const wrapper = scroll?.querySelector(`[data-page="${pageNumber}"]`);
  const scrollCanvas = wrapper?.querySelector("canvas");
  const scrollLayer = wrapper?.querySelector(".textLayer");
  const hasScrollTarget = Boolean(scrollCanvas && scrollLayer);
  const mainLayerMatches =
    !scrollMode &&
    Boolean(canvas) &&
    Boolean(textLayer) &&
    Number(textLayer.dataset.pageNumber) === Number(pageNumber);

  if (!background) {
    if (scrollMode && !hasScrollTarget) {
      throw new Error(
        "Desplázate hasta esa página para que esté renderizada y vuelve a pulsar OCR.",
      );
    }
    if (!scrollMode && !mainLayerMatches) {
      throw new Error(
        "La página aún se está renderizando. Espera un momento y vuelve a pulsar OCR.",
      );
    }
  }

  const targetIsLive = scrollMode ? hasScrollTarget : mainLayerMatches;
  let targetCanvas = null;
  let targetLayer = null;
  if (targetIsLive) {
    targetCanvas = scrollMode ? scrollCanvas : canvas;
    targetLayer = scrollMode ? scrollLayer : textLayer;
  } else if (background) {
    targetLayer = document.createElement("div");
    targetLayer.className = "textLayer";
    targetLayer.dataset.pageNumber = String(pageNumber);
  }

  if (
    !targetLayer ||
    (!background && Number(targetLayer.dataset.pageNumber) !== Number(pageNumber))
  ) {
    throw new Error("La página aún se está renderizando. Espera un momento y vuelve a pulsar OCR.");
  }

  const pageRotation = scrollMode
    ? Number(page.rotate || 0)
    : (((Number(page.rotate || 0) + rotation) % 360) + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
  const measuredScale =
    targetCanvas?.width && baseViewport.width ? targetCanvas.width / baseViewport.width : scale;
  const viewport = page.getViewport({ scale: measuredScale, rotation: pageRotation });
  const expectedRenderToken = wrapper?.dataset.renderToken;

  const result = await import("./ocr.js").then(({ runOCR }) =>
    runOCR({
      textLayer: targetLayer,
      page,
      viewport,
      force: true,
      pageNumber,
      onProgress,
      isCurrent: () => {
        let activeDocument = null;
        try {
          activeDocument = getPdfDoc();
        } catch {
          return false;
        }
        if (activeDocument !== pdfDoc) return false;
        if (background) return true;
        if (scrollMode) {
          return (
            targetLayer.isConnected &&
            Number(targetLayer.dataset.pageNumber) === Number(pageNumber) &&
            wrapper?.dataset.renderToken === expectedRenderToken &&
            wrapper.contains(targetLayer)
          );
        }
        return (
          expectedGeneration === renderState.generation &&
          targetLayer.isConnected &&
          Number(targetLayer.dataset.pageNumber) === Number(pageNumber)
        );
      },
    }),
  );

  if (result.repaired) {
    renderState.quality.set(pageNumber, {
      score: 1,
      isCorrupt: false,
      ocrRepaired: true,
      wordCount: result.wordCount,
    });
    if (background) {
      await applyCachedOCRToLivePage({ page, pageNumber, canvas, textLayer });
    } else {
      onPageRendered?.(pageNumber);
    }
  }
  return result;
}
