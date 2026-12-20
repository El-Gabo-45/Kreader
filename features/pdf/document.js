/**
 * features/pdf/document.js - Carga de documentos PDF con pdf.js local.
 *
 * Importa pdfjs-dist como módulo ES (sin CDN). Los recursos del worker,
 * CMaps y fuentes se sirven desde public/pdfjs/ (100% local).
 */
import * as pdfjsModule from "pdfjs-dist";

function getPdfjsLib() {
  return globalThis.pdfjsLib?.getDocument ? globalThis.pdfjsLib : pdfjsModule;
}

let pdfDoc = null;
let url = null;

function resourceUrl(path) {
  return new URL(path, document.baseURI).href;
}

export { pdfjsModule as pdfjsLib };

export async function loadPDF(pdfUrl, options = {}) {
  const pdfjsLib = getPdfjsLib();

  if (pdfjsLib?.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      options.workerSrc || resourceUrl("./pdfjs/pdf.worker.mjs");
  }

  const documentOptions = {
    url: pdfUrl,
    cMapUrl: options.cMapUrl || resourceUrl("./pdfjs/cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: options.standardFontDataUrl || resourceUrl("./pdfjs/standard_fonts/"),
    useSystemFonts: true,
    ...options.getDocumentOptions,
  };

  try {
    const task = pdfjsLib.getDocument(documentOptions);
    pdfDoc = task.promise ? await task.promise : await task;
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
