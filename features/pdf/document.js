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

export async function loadPDF(pdfUrl, options = {}) {
  const lib = await getPdfjsLib();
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

  try {
    const task = lib.getDocument(documentOptions);
    const resolved = task instanceof Promise ? await task : task;
    pdfDoc = resolved.promise ? await resolved.promise : resolved;
    url = pdfUrl;
  } catch (error) {
    throw new Error(`No se pudo cargar el PDF: ${error.message}`, { cause: error });
  }
  return pdfDoc;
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
