/**
 * features/pdf/pdfRenderer.js - Fachada del renderizador PDF.
 *
 * Orquesta document.js (carga) y pageRenderer.js (render)
 * exponiendo una API unificada para el resto de la aplicación.
 * No contiene lógica de render directa ni de carga de documento.
 */

import { loadPDF } from "./document.js";
import {
  renderPage as renderPageImpl,
  zoomIn as zoomInImpl,
  zoomOut as zoomOutImpl,
  rotateLeft as rotateLeftImpl,
  rotateRight as rotateRightImpl,
  flip as flipImpl,
  getScale,
  setScale,
  getRotation,
  setRotation,
  runOCRForPage,
} from "./pageRenderer.js";

let currentPage = 1;

export async function createPdfRenderer({ canvas, textLayer, viewer, url, onPageRendered }) {
  const pdfjsLibInstance = window.pdfjsLib || window["pdfjs-dist/build/pdf"];

  if (!pdfjsLibInstance) {
    throw new Error("pdf.js library not loaded. Ensure the pdf.js CDN script is included.");
  }

  const pdfDoc = await loadPDF(url);
  setScale(1.5);
  setRotation(0);
  currentPage = 1;

  const api = {
    renderPage: async (pageNumber, animate = false) => {
      const rendered = await renderPageImpl({
        pageNumber,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
        onPageRendered,
        animate,
      });
      if (rendered) currentPage = pageNumber;
      return rendered;
    },
    zoomIn: () => {
      zoomInImpl();
      renderPageImpl({
        pageNumber: currentPage,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
      });
    },
    zoomOut: () => {
      zoomOutImpl();
      renderPageImpl({
        pageNumber: currentPage,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
      });
    },
    rotateLeft: () => {
      rotateLeftImpl();
      renderPageImpl({
        pageNumber: currentPage,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
        animate: true,
      });
    },
    rotateRight: () => {
      rotateRightImpl();
      renderPageImpl({
        pageNumber: currentPage,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
        animate: true,
      });
    },
    flip: () => {
      flipImpl();
      renderPageImpl({
        pageNumber: currentPage,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
        animate: true,
      });
    },
    totalPages: pdfDoc.numPages,
    getCurrentPage: () => currentPage,
    getCurrentRotation: () => getRotation(),
    getPdfDoc: () => pdfDoc,
    getPdfUrl: () => url,
    isLoaded: () => pdfDoc !== null,
    runOCR: (pageNumber = currentPage, options = {}) =>
      runOCRForPage({
        pageNumber,
        pdfDoc,
        canvas,
        textLayer,
        onPageRendered,
        ...options,
      }).then((result) => {
        if (result.repaired) currentPage = pageNumber;
        return result;
      }),
  };

  return api;
}

// Re-exportar para uso directo en tests y otros módulos
export { loadPDF };
export { getScale, setScale, getRotation, setRotation };
