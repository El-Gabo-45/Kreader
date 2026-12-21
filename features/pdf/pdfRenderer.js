/**
 * features/pdf/pdfRenderer.js - Fachada del renderizador PDF.
 *
 * Orquesta document.js (carga) y pageRenderer.js (render)
 * exponiendo una API unificada para el resto de la aplicación.
 */

import { loadPDF } from "./document.js";
import { renderAnnotations } from "../annotations/renderer.js";
import { getPdfAnnotations, removePdfAnnotations } from "../annotations/pdfAnnotationActions.js";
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
    getAnnotations: () => getPdfAnnotations().map((annotation) => ({ ...annotation })),
    deleteAnnotation: (target) => {
      const removed = removePdfAnnotations(target);
      if (removed > 0) renderAnnotations(viewer, currentPage);
      return removed;
    },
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

export { loadPDF };
export { getScale, setScale, getRotation, setRotation };
