/**
 * Carga PDF.js con sus recursos auxiliares relativos al documento.
 * Esto mantiene worker, CMaps y fuentes funcionando en /Kreader/ (GitHub Pages)
 * y en otros despliegues alojados bajo una subruta.
 */
let pdfDoc = null;
let url = null;

function resourceUrl(path) {
  return new URL(path, document.baseURI).href;
}

export async function loadPDF(pdfUrl, options = {}) {
  const pdfjsLib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
  if (!pdfjsLib) {
    throw new Error("No se cargó PDF.js. Comprueba el script pdf.min.js.");
  }

  // El worker local incluido en public/pdfjs pertenece a PDF.js 3.11.174,
  // la misma versión que carga index.html desde cdnjs.
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    options.workerSrc || resourceUrl("./pdfjs/pdf.worker.js");

  const documentOptions = {
    url: pdfUrl,
    cMapUrl: options.cMapUrl || resourceUrl("./pdfjs/cmaps/"),
    cMapPacked: true,
    standardFontDataUrl:
      options.standardFontDataUrl || resourceUrl("./pdfjs/standard_fonts/"),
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
