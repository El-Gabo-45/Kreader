/**
 * features/pdf/debug.js - Herramientas de debug para el lector PDF.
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

import { getPageTextQuality } from "./pageRenderer.js";
import { cleanTextLayer, runOCR } from "./ocr.js";

let currentPdfRenderer = null;
let currentPageNumber = 1;

export function registerRenderer(renderer) {
  currentPdfRenderer = renderer;
}

export function setPageNumber(page) {
  currentPageNumber = page;
}

export function getPageText(pageNumber = currentPageNumber) {
  const pageEl = document.getElementById(`scroll-page-${pageNumber}`);
  if (pageEl) {
    const tl = pageEl.querySelector(".textLayer");
    if (tl) return tl.textContent || "";
  }

  const tl = document.querySelector(".textLayer");
  if (tl) return tl.textContent || "";

  return null;
}

export function getQuality(pageNumber) {
  const q = getPageTextQuality(pageNumber);
  if (!q) return { score: null, isCorrupt: null, details: null, note: "No analizado aún" };
  return q;
}

export async function forceOCR(pageNumber) {
  if (!currentPdfRenderer) {
    console.error("[DEBUG] No hay renderer registrado");
    return;
  }

  const pdfDoc = currentPdfRenderer.getPdfDoc();
  if (!pdfDoc) {
    console.error("[DEBUG] No hay PDF cargado");
    return;
  }

  try {
    const page = await pdfDoc.getPage(pageNumber);

    const pageEl = document.getElementById(`scroll-page-${pageNumber}`);
    let textLayer = null;
    let viewport = null;

    if (pageEl) {
      textLayer = pageEl.querySelector(".textLayer");
      const canvas = pageEl.querySelector("canvas");
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const baseViewport = page.getViewport({ scale: 1 });
        viewport = page.getViewport({ scale: rect.width / baseViewport.width });
      }
    }

    if (!textLayer) {
      textLayer = document.querySelector(".textLayer");
      const canvas = document.querySelector("canvas");
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const baseViewport = page.getViewport({ scale: 1 });
        viewport = page.getViewport({ scale: rect.width / baseViewport.width });
      }
    }

    if (!textLayer) {
      console.error(`[DEBUG] No se encontró ningún text layer para la página ${pageNumber}`);
      return;
    }

    if (!viewport) {
      viewport = page.getViewport({ scale: 1.5 });
    }

    const before = textLayer.textContent || "";
    console.log(`[DEBUG] Texto antes del OCR (página ${pageNumber}):`, before.substring(0, 200));

    // Primero limpiar caracteres de control del texto embebido
    // First clean control characters from embedded text
    const cleaned = cleanTextLayer(textLayer);
    console.log(
      `[DEBUG] Limpieza: ${cleaned.cleaned} spans limpiados, ${cleaned.removed} eliminados`,
    );

    const result = await runOCR({
      textLayer,
      page,
      viewport,
      force: true,
    });

    if (result.repaired) {
      const after = textLayer.textContent || "";
      console.log(`[DEBUG] OCR completado. ${result.wordCount} palabras reconstruidas`);
      console.log(`[DEBUG] Texto después del OCR:`, after.substring(0, 200));
    } else {
      console.log("[DEBUG] OCR sin cambios:", result.error || "operación cancelada o sin palabras");
    }
  } catch (err) {
    console.error("[DEBUG] Error forzando OCR:", err);
  }
}

export function status() {
  const q = getQuality(currentPageNumber);
  const text = getPageText();
  return {
    page: currentPageNumber,
    quality: q,
    textLength: text ? text.length : 0,
    textPreview: text ? text.substring(0, 100) : null,
    rendererRegistered: !!currentPdfRenderer,
  };
}

const debug = {
  quality: getQuality,
  text: getPageText,
  forceOCR,
  status,
  registerRenderer,
  setPageNumber,
};

if (typeof window !== "undefined") {
  window.__KreaderDebug = debug;
}

export default debug;
