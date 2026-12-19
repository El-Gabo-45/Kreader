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
} from "./pageRenderer.js";

let currentPage = 1;

export async function createPdfRenderer({ canvas, textLayer, viewer, url, onPageRendered }) {
  const pdfjsLibInstance = window.pdfjsLib || window["pdfjs-dist/build/pdf"];

  if (!pdfjsLibInstance) {
    throw new Error("pdf.js library not loaded. Ensure the pdf.js CDN script is included.");
  }

  const pdfDoc = await loadPDF(url);

  const api = {
    renderPage: (pageNumber, animate = false) =>
      renderPageImpl({
        pageNumber,
        canvas,
        textLayer,
        viewer,
        pdfjsLib: pdfjsLibInstance,
        pdfDoc,
        onPageRendered,
        animate,
      }).then(() => {
        currentPage = pageNumber;
      }),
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
  };

  return api;
}

// Re-exportar para uso directo en tests y otros módulos
export { loadPDF };
export { getScale, setScale, getRotation, setRotation };
