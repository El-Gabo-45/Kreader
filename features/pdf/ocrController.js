/**
 * features/pdf/ocrController.js - Controlador de OCR para PDF.
 *
 * Controla la interacción del usuario con el OCR, incluyendo botones y estado.
 * Controls user interaction with OCR, including buttons and status.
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
 */
export function initOCRController({ pdf }) {
  const button = document.getElementById("pdf-ocr-btn");
  const status = document.getElementById("pdf-ocr-status");
  const language =
    button?.closest(".toolbar__ocr-controls")?.querySelector(".toolbar__ocr-language") ??
    document.querySelector(".toolbar__ocr-language");
  if (!button || !pdf?.runOCR) return;

  button.addEventListener("click", async () => {
    const pageInput = document.querySelector(".toolbar__input--page");
    const page = Math.max(
      1,
      Math.min(pdf.totalPages, Number.parseInt(pageInput?.value, 10) || pdf.getCurrentPage()),
    );

    if (language) language.hidden = false;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    status?.removeAttribute("data-state");
    if (status) status.textContent = `Preparando OCR · página ${page}`;

    const pages = [page];
    if (page < pdf.totalPages) pages.push(page + 1);

    try {
      const results = [];
      let linesRepaired = 0;
      for (const pageNumber of pages) {
        if (status && pageNumber !== page) {
          status.textContent = `Preparando OCR · página ${pageNumber}`;
        }
        const result = await pdf.runOCR(pageNumber, {
          onProgress: ({ status: message }) => {
            if (status && message) status.textContent = message;
          },
        });
        results.push(result);
        if (result?.repaired) {
          linesRepaired += Number(result.lineCount) || 0;
        }
      }

      const cancelled = results.some((result) => result?.cancelled);
      const repaired = results.some((result) => result?.repaired);
      if (cancelled) {
        if (status) status.textContent = "La página cambió durante el OCR. Vuelve a intentarlo.";
        status?.setAttribute("data-state", "error");
      } else if (repaired) {
        if (status) status.textContent = `OCR reconstruyó ${linesRepaired} líneas de texto.`;
        status?.setAttribute("data-state", "success");
      } else {
        const failed = results.find((result) => result?.error)?.error;
        if (status) status.textContent = failed || "No se detectó texto en esta página.";
        status?.setAttribute("data-state", "error");
      }
    } catch (error) {
      console.error("[PaddleOCR] Error en OCR manual:", error);
      if (status) status.textContent = `OCR falló: ${error.message}`;
      status?.setAttribute("data-state", "error");
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (language) language.hidden = true;
    }
  });
}
