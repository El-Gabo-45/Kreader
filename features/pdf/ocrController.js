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

    try {
      const result = await pdf.runOCR(page, {
        onProgress: ({ status: message }) => {
          if (status && message) status.textContent = message;
        },
      });

      if (result.cancelled) {
        if (status) status.textContent = "La página cambió durante el OCR. Vuelve a intentarlo.";
        status?.setAttribute("data-state", "error");
      } else if (result.repaired) {
        if (status) status.textContent = `OCR reconstruyó ${result.lineCount} líneas de texto.`;
        status?.setAttribute("data-state", "success");
      } else {
        if (status) status.textContent = result.error || "No se detectó texto en esta página.";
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
