/**
 * features/pdf/pdfRenderer.js - Fachada del renderizador PDF.
 * features/pdf/pdfRenderer.js - PDF renderer facade.
 *
 * Orquesta document.js (carga) y pageRenderer.js (render)
 * exponiendo una API unificada para el resto de la aplicación.
 * Orchestrates document.js (loading) and pageRenderer.js (rendering)
 * exposing a unified API for the rest of the application.
 *
 * Exponer en window.__KreaderDebug para usar desde la consola del navegador.
 * Comandos disponibles:
 *   __KreaderDebug.quality(page)   - Calidad del texto de una página
 *   __KreaderDebug.forceOCR(page)  - Forzar OCR en una página
 *   __KreaderDebug.text(page)      - Texto extraído de una página
 *   __KreaderDebug.status()        - Estado general del renderizador
 *   __KreaderDebug.registerRenderer(renderer) - Registrar el renderer PDF actual
 *   __KreaderDebug.setPageNumber(page) - Establecer la página actual para debug
 *
 * Debug tools for the PDF reader.
 *
 * Expose on window.__KreaderDebug for use from the browser console.
 * Available commands:
 *   __KreaderDebug.quality(page)   - Text quality of a page
 *   __KreaderDebug.forceOCR(page)  - Force OCR on a page
 *   __KreaderDebug.text(page)      - Extracted text of a page
 *   __KreaderDebug.status()        - Overall renderer status
 *   __KreaderDebug.registerRenderer(renderer) - Register the current PDF renderer
 *   __KreaderDebug.setPageNumber(page) - Set the current page for debug
 */

import { activatePDF, destroyPDF, getPdfDoc, loadPDF } from "./document.js";
import { renderAnnotations } from "../annotations/renderer.js";
import { getPdfAnnotations, removePdfAnnotations } from "../annotations/pdfAnnotationActions.js";
import {
  renderPage as renderPageImpl,
  getScale,
  setScale,
  getRotation,
  setRotation,
  runOCRForPage,
  cancelRender,
  setActivePageQualityCanvas,
  transferPageQuality,
} from "./pageRenderer.js";

export async function createPdfRenderer({
  canvas,
  textLayer,
  viewer,
  url,
  onPageRendered,
  signal = null,
  deferActivation = false,
  initialScale = null,
  initialRotation = null,
}) {
  const pdfDoc = await loadPDF(url, { signal, activate: !deferActivation });
  if (signal?.aborted) {
    await destroyPDF(pdfDoc);
    const error = new DOMException("La carga del PDF fue cancelada.", "AbortError");
    throw error;
  }
  const requestedScale = initialScale == null ? Number.NaN : Number(initialScale);
  const requestedRotation = initialRotation == null ? Number.NaN : Number(initialRotation);
  let currentScale = Number.isFinite(requestedScale)
    ? Math.max(0.5, Math.min(4, requestedScale))
    : deferActivation
      ? getScale()
      : 1.5;
  let currentRotation = Number.isFinite(requestedRotation)
    ? ((requestedRotation % 360) + 360) % 360
    : deferActivation
      ? getRotation()
      : 0;
  if (!deferActivation) {
    setScale(currentScale);
    setRotation(currentRotation);
    setActivePageQualityCanvas(canvas);
  }
  let currentPage = 1;
  let activated = !deferActivation;

  const ocrInFlight = new Map();
  const ocrResults = new Map();
  let ocrAheadEnabled = false;
  let destroyed = false;

  function normalizeOcrPage(pageNumber) {
    const max = Math.max(1, Number(pdfDoc.numPages) || 1);
    const requested = Math.round(Number(pageNumber) || currentPage);
    return Math.min(Math.max(requested, 1), max);
  }

  function storeOCRResult(page, result) {
    if (destroyed) return result;
    if (result && !result.cancelled) ocrResults.set(page, result);
    return result;
  }

  function prefetchOCR(pageNumber, { allowCurrent = false } = {}) {
    if (destroyed || !ocrAheadEnabled) return Promise.resolve(null);
    const page = normalizeOcrPage(pageNumber);
    if (!allowCurrent && page <= currentPage) return Promise.resolve(null);
    if (ocrResults.has(page)) return Promise.resolve(ocrResults.get(page));
    if (ocrInFlight.has(page)) return ocrInFlight.get(page);

    let promise;
    promise = runOCRForPage({
      pageNumber: page,
      pdfDoc,
      canvas,
      textLayer,
      background: true,
    })
      .then((result) => {
        const recorded = storeOCRResult(page, result);
        if (!destroyed && recorded?.repaired && currentPage === page) onPageRendered?.(page);
        return recorded;
      })
      .catch((error) => ({
        repaired: false,
        wordCount: 0,
        lineCount: 0,
        error: error?.message || String(error),
      }))
      .finally(() => {
        if (ocrInFlight.get(page) === promise) ocrInFlight.delete(page);
      });
    ocrInFlight.set(page, promise);
    return promise;
  }

  function prepareOCRForNavigation(page) {
    if (!ocrAheadEnabled) return;
    // Asegura la página visible (por si se saltó el prefetch) y anticipa la siguiente.
    // Ensure the visible page (in case prefetch was skipped) and prefetch the next one.
    void prefetchOCR(page, { allowCurrent: true });
    void prefetchOCR(page + 1);
  }

  function renderCurrentPage(options = {}) {
    if (destroyed) return;
    renderPageImpl({
      pageNumber: currentPage,
      canvas,
      textLayer,
      viewer,
      pdfDoc,
      renderScale: currentScale,
      renderRotation: currentRotation,
      ...options,
    }).catch((error) => {
      console.warn("No se pudo renderizar la página:", error);
    });
  }

  const api = {
    /** Cambia las superficies de dibujo sin reconstruir el renderer. */
    attachSurface: (surface = {}) => {
      if (destroyed) return false;
      if (surface.canvas && surface.canvas !== canvas) {
        transferPageQuality(canvas, surface.canvas);
        canvas = surface.canvas;
      }
      if (surface.textLayer) textLayer = surface.textLayer;
      if (surface.viewer) viewer = surface.viewer;
      return true;
    },
    /** Desconecta la cancelación de preparación cuando el renderer ya se publicó. */
    detachAbortSignal: () => signal?.removeEventListener("abort", handleAbort),
    /** Publica el documento preparado como el PDF activo de la aplicación. */
    activate: () => {
      if (destroyed || !activatePDF(pdfDoc, url)) return false;
      setScale(currentScale);
      setRotation(currentRotation);
      setActivePageQualityCanvas(canvas);
      activated = true;
      return true;
    },
    setScale: (value) => {
      if (destroyed) return false;
      const requested = Number(value);
      if (Number.isFinite(requested)) {
        currentScale = Math.max(0.5, Math.min(4, requested));
      }
      if (activated) setScale(currentScale);
      renderCurrentPage();
      return currentScale;
    },
    renderPage: async (pageNumber, animate = false) => {
      if (destroyed) return false;
      const requestedPage = normalizeOcrPage(pageNumber);
      currentPage = requestedPage;
      // Inicia el prefetch antes de esperar el render: si una navegación rápida
      // lo cancela, la página siguiente ya quedó en marcha.
      prepareOCRForNavigation(requestedPage);
      return renderPageImpl({
        pageNumber,
        canvas,
        textLayer,
        viewer,
        pdfDoc,
        onPageRendered,
        animate,
        renderScale: currentScale,
        renderRotation: currentRotation,
      });
    },
    zoomIn: () => {
      currentScale = Math.min(4, currentScale + 0.25);
      if (activated && !destroyed) setScale(currentScale);
      renderCurrentPage();
    },
    zoomOut: () => {
      currentScale = Math.max(0.5, currentScale - 0.25);
      if (activated && !destroyed) setScale(currentScale);
      renderCurrentPage();
    },
    rotateLeft: () => {
      currentRotation = (currentRotation + 270) % 360;
      if (activated && !destroyed) setRotation(currentRotation);
      renderCurrentPage({ animate: true });
    },
    rotateRight: () => {
      currentRotation = (currentRotation + 90) % 360;
      if (activated && !destroyed) setRotation(currentRotation);
      renderCurrentPage({ animate: true });
    },
    flip: () => {
      currentRotation = (currentRotation + 180) % 360;
      if (activated && !destroyed) setRotation(currentRotation);
      renderCurrentPage({ animate: true });
    },
    totalPages: pdfDoc.numPages,
    getCurrentPage: () => currentPage,
    setCurrentPage: (pageNumber) => {
      const requested = Math.round(Number(pageNumber) || 1);
      currentPage = Math.min(Math.max(requested, 1), Math.max(1, pdfDoc.numPages || 1));
      prepareOCRForNavigation(currentPage);
      return currentPage;
    },
    getCurrentRotation: () => currentRotation,
    getPdfDoc: () => pdfDoc,
    getPdfUrl: () => url,
    isLoaded: () => !destroyed && pdfDoc !== null,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      signal?.removeEventListener("abort", handleAbort);
      cancelRender(canvas);
      ocrInFlight.clear();
      ocrResults.clear();
      try {
        if (activated) {
          try {
            if (getPdfDoc() === pdfDoc) setActivePageQualityCanvas(null);
          } catch {
            // The renderer may already have been detached from the active document.
          }
        }
        void Promise.resolve(destroyPDF(pdfDoc)).catch(() => {});
      } catch {
        // Destruir un documento ya cerrado no debe provocar un rechazo global.
      }
    },
    getAnnotations: () => getPdfAnnotations().map((annotation) => ({ ...annotation })),
    deleteAnnotation: (target) => {
      const removed = removePdfAnnotations(target);
      if (removed > 0) renderAnnotations(viewer, currentPage);
      return removed;
    },
    runOCR: async (pageNumber = currentPage, options = {}) => {
      if (destroyed) return { cancelled: true, repaired: false };
      ocrAheadEnabled = true;
      const page = normalizeOcrPage(pageNumber);
      const continuePrefetch = (result) => {
        if (result && !result.cancelled && page === currentPage && page < pdfDoc.numPages) {
          void prefetchOCR(page + 1);
        }
        return result;
      };
      if (page > currentPage) {
        if (ocrInFlight.has(page)) {
          const pending = await ocrInFlight.get(page);
          if (pending && !pending.cancelled) return continuePrefetch(pending);
        } else if (ocrResults.has(page) && !options.force) {
          return continuePrefetch(ocrResults.get(page));
        }
      }
      if (ocrInFlight.has(page)) {
        const pending = await ocrInFlight.get(page);
        if (pending && !pending.cancelled) return continuePrefetch(pending);
      }

      let promise;
      promise = runOCRForPage({
        pageNumber: page,
        pdfDoc,
        canvas,
        textLayer,
        onPageRendered,
        ...options,
      })
        .then((result) => storeOCRResult(page, result))
        .finally(() => {
          if (ocrInFlight.get(page) === promise) ocrInFlight.delete(page);
        });
      ocrInFlight.set(page, promise);
      const result = await promise;
      return continuePrefetch(result);
    },
  };

  function handleAbort() {
    if (!activated) api.destroy();
  }

  if (signal) {
    signal.addEventListener("abort", handleAbort, { once: true });
    if (signal.aborted) handleAbort();
  }

  return api;
}

export { loadPDF };
export { getScale, setScale, getRotation, setRotation };
