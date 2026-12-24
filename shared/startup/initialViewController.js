/**
 * Decide la pantalla inicial del lector:
 * - Si existe un último documento, se restaura directamente sin abrir la biblioteca.
 * - La biblioteca solo se abre cuando no hay lectura previa o la restauración falla.
 * - Si la persona ya abrió un archivo manualmente, no se pisa esa acción.
 */
export async function resolveInitialView({
  loadLastDocument,
  loadDocument,
  openLibrary,
  isManualOpen = () => false,
} = {}) {
  if (isManualOpen()) return "manual";

  let lastDocument = null;
  try {
    lastDocument = (await loadLastDocument?.()) || null;
  } catch {
    lastDocument = null;
  }

  if (lastDocument?.file && !isManualOpen()) {
    let restored = false;
    try {
      restored = Boolean(await loadDocument?.(lastDocument.file));
    } catch {
      restored = false;
    }
    if (restored && !isManualOpen()) return "document";
  }

  if (!isManualOpen()) await openLibrary?.();
  return isManualOpen() ? "manual" : "library";
}
