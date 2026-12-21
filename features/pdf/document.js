/**
 * features/pdf/document.js - Carga de documentos PDF con pdf.js local.
 *
 * Importa pdfjs-dist como módulo ES (sin CDN). Los recursos del worker,
 * CMaps y fuentes se sirven desde public/pdfjs/ (100% local).
 */
import * as pdfjsModule from "pdfjs-dist";

function getPdfjsLib() {
  const injected = globalThis.pdfjsLib || globalThis.window?.pdfjsLib;
  return injected?.getDocument ? injected : pdfjsModule;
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
    let task = pdfjsLib.getDocument(documentOptions);
    // Compatibilidad con mocks/abstracciones que devuelven una Promise del
    // LoadingTask y con la API normal de PDF.js, que devuelve el LoadingTask.
    if (task && typeof task.then === "function") task = await task;
    pdfDoc = task?.promise ? await task.promise : task;
    if (!pdfDoc || typeof pdfDoc.getPage !== "function") {
      throw new TypeError("PDF.js no devolvió un documento válido (getPage no disponible).");
    }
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
