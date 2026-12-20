export function initOCRController({ pdf }) {
  const button = document.getElementById("pdf-ocr-btn");
  const language = document.getElementById("pdf-ocr-language");
  const status = document.getElementById("pdf-ocr-status");
  if (!button || !pdf?.runOCR) return;

  button.addEventListener("click", async () => {
    const pageInput = document.querySelector(".toolbar__input--page");
    const page = Math.max(
      1,
      Math.min(pdf.totalPages, Number.parseInt(pageInput?.value, 10) || pdf.getCurrentPage()),
    );
    button.disabled = true;
    status?.removeAttribute("data-state");
    if (status) status.textContent = `Preparando OCR · página ${page}`;

    try {
      const result = await pdf.runOCR(page, {
        languages: language?.value || "spa+eng",
        onProgress: ({ status: label, progress }) => {
          if (status) {
            const percent = Number.isFinite(progress) && progress > 0
              ? ` ${Math.round(progress * 100)}%`
              : "";
            status.textContent = `${label || "Procesando OCR"}${percent}`;
          }
        },
      });

      if (result.cancelled) {
        status && (status.textContent = "La página cambió durante el OCR. Vuelve a intentarlo.");
        status?.setAttribute("data-state", "error");
      } else if (result.repaired) {
        status && (status.textContent = `Texto reconstruido: ${result.wordCount} palabras`);
        status?.setAttribute("data-state", "success");
      } else {
        status && (status.textContent =
          result.error || "No se detectó texto. Prueba otro idioma o una página más nítida.");
        status?.setAttribute("data-state", "error");
      }
    } catch (error) {
      console.error("[OCR] Error en OCR manual:", error);
      status && (status.textContent = `OCR falló: ${error.message}`);
      status?.setAttribute("data-state", "error");
    } finally {
      button.disabled = false;
    }
  });
}
