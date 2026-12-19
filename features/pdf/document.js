/**
 * features/pdf/document.js - Carga y manejo del documento PDF.
 *
 * Responsabilidad única: obtener el pdfDoc de pdf.js y exponer
 * metadatos (numPages) y acceso a páginas individuales.
 * No toca el DOM, no renderiza canvas, no gestiona textLayer.
 */

let pdfDoc = null;
let url = null;

export async function loadPDF(pdfjsLib, pdfUrl) {
  if (!pdfjsLib) {
    throw new Error("pdf.js library not loaded. Ensure the pdf.js CDN script is included.");
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  try {
    const result = await pdfjsLib.getDocument(pdfUrl);
    // pdf.js real: getDocument() devuelve { promise: Promise<PDFDocument> }
    // Algunos mocks: getDocument() es async y devuelve Promise<{ promise: PDFDocument }>
    pdfDoc = result.promise ? await result.promise : await result;
    url = pdfUrl;
  } catch (err) {
    throw new Error(`Failed to load PDF: ${err.message}`);
  }

  return pdfDoc;
}

export function getPdfDoc() {
  if (!pdfDoc) {
    throw new Error("PDF document not loaded. Call loadPDF() first.");
  }
  return pdfDoc;
}

export function getPdfUrl() {
  return url;
}
export function getTotalPages() {
  if (!pdfDoc) return 0;
  return pdfDoc.numPages;
}

export function isLoaded() {
  return pdfDoc !== null;
}
