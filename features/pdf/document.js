/**
 * features/pdf/document.js - Carga de documentos PDF.
 * features/pdf/document.js - PDF document loading.
 *
 * Usa pdfjs-dist como módulo ES local (sin CDN). Los recursos del worker,
 * CMaps y fuentes se sirven desde public/pdfjs/ (100% local).
 * En entornos de prueba, usa window.pdfjsLib si está disponible (mockeado).
 *
 * Uses pdfjs-dist as a local ES module (no CDN). Worker, CMaps, and fonts are served from public/pdfjs/ (100% local).
 * In test environments, uses window.pdfjsLib if available (mocked).
 */
let pdfDoc = null;
let url = null;
let loadGeneration = 0;

function createAbortError() {
  return new DOMException("La carga del PDF fue cancelada.", "AbortError");
}

function resourceUrl(path) {
  return new URL(path, document.baseURI).href;
}

function getPdfResourceUrls() {
  return {
    cMapUrl: resourceUrl("./pdfjs/cmaps/"),
    standardFontDataUrl: resourceUrl("./pdfjs/standard_fonts/"),
  };
}

export { getPdfResourceUrls };

let pdfjsDistModule = null;

async function ensurePdfjsDist() {
  if (!pdfjsDistModule) {
    pdfjsDistModule = await import("pdfjs-dist");
    pdfjsDistModule.GlobalWorkerOptions.workerSrc = resourceUrl("./pdfjs/pdf.worker.mjs");
  }
  return pdfjsDistModule;
}

function getPdfjsLib() {
  if (typeof window !== "undefined" && window.pdfjsLib) {
    return window.pdfjsLib;
  }
  return ensurePdfjsDist();
}

export { getPdfjsLib, ensurePdfjsDist };

/**
 * Hace activo un documento ya cargado. Separar carga y activación permite
 * preparar un PDF nuevo sin sustituir el que todavía está visible.
 */
export function activatePDF(target, targetUrl = null) {
  if (!target) return false;
  pdfDoc = target;
  url = targetUrl;
  return true;
}

export async function loadPDF(pdfUrl, options = {}) {
  const generation = ++loadGeneration;
  const signal = options.signal;
  if (signal?.aborted) throw createAbortError();

  const lib = await getPdfjsLib();
  if (signal?.aborted || generation !== loadGeneration) throw createAbortError();
  lib.GlobalWorkerOptions.workerSrc = resourceUrl("./pdfjs/pdf.worker.mjs");
  const resources = getPdfResourceUrls();
  const documentOptions = {
    url: pdfUrl,
    cMapUrl: options.cMapUrl || resources.cMapUrl,
    cMapPacked: true,
    standardFontDataUrl: options.standardFontDataUrl || resources.standardFontDataUrl,
    useSystemFonts: true,
    ...options.getDocumentOptions,
  };

  let abortTask = null;
  try {
    const task = lib.getDocument(documentOptions);
    abortTask = () => {
      // PDF.js LoadingTask.destroy() cancels network/worker activity while the
      // promise below settles with the corresponding cancellation error.
      try {
        void Promise.resolve(task?.destroy?.()).catch(() => {});
      } catch {
        // The loading promise is still guarded by the AbortSignal below.
      }
    };
    signal?.addEventListener("abort", abortTask, { once: true });
    const resolved = task instanceof Promise ? await task : task;
    const loadedDocument = resolved.promise ? await resolved.promise : resolved;
    if (signal?.aborted || generation !== loadGeneration) {
      await loadedDocument?.destroy?.();
      throw createAbortError();
    }
    if (options.activate !== false) activatePDF(loadedDocument, pdfUrl);
    return loadedDocument;
  } catch (error) {
    if (signal?.aborted || generation !== loadGeneration || error?.name === "AbortError") {
      throw createAbortError();
    }
    throw new Error(`No se pudo cargar el PDF: ${error.message}`, { cause: error });
  } finally {
    if (abortTask) signal?.removeEventListener("abort", abortTask);
  }
}

export function getPdfDoc() {
  if (!pdfDoc) throw new Error("No hay un PDF cargado. Ejecuta loadPDF() primero.");
  return pdfDoc;
}
export function getPdfUrl() {
  return url;
}
export function getTotalPages() {
  return pdfDoc?.numPages || 0;
}
export function isLoaded() {
  return pdfDoc !== null;
}

/** Libera el documento indicado sin borrar el estado de uno más reciente. */
export function destroyPDF(target = pdfDoc) {
  if (!target) return;
  if (pdfDoc === target) {
    pdfDoc = null;
    url = null;
  }
  return target.destroy?.();
}
