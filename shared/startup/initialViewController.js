/**
 * Decide la pantalla inicial del lector:
 * - Si la última vista fue la biblioteca, se abre la biblioteca sin cargar el libro.
 * - Si la última vista fue un documento (o es el formato previo sin vista guardada),
 *   se restaura el último documento si existe; si falla, se abre la biblioteca.
 * - La biblioteca solo se abre cuando no hay lectura previa o la restauración falla.
 * - Si la persona ya abrió un archivo manualmente, no se pisa esa acción.
 */
export async function resolveInitialView({
  loadLastDocument,
  loadLastView = null,
  loadDocument,
  openLibrary,
  isManualOpen = () => false,
} = {}) {
  if (isManualOpen()) return "manual";

  let lastView = null;
  try {
    lastView = (await loadLastView?.()) || null;
  } catch {
    lastView = null;
  }

  if (lastView === "library") {
    if (!isManualOpen()) await openLibrary?.();
    return isManualOpen() ? "manual" : "library";
  }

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
