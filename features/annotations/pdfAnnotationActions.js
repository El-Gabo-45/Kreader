import { annotations } from "./state.js";
import { saveActiveAnnotations } from "../../shared/storage/annotationStore.js";

/**
 * Sustituye las anotaciones en memoria por las recuperadas de un documento.
 * Se usa al abrir un PDF para restaurar sus anotaciones persistentes.
 */
export function replacePdfAnnotations(list) {
  annotations.length = 0;
  if (!Array.isArray(list)) return;
  for (const annotation of list) {
    if (!annotation || annotation.source === "search") continue;
    annotations.push({ ...annotation });
  }
}

/**
 * Devuelve únicamente las anotaciones creadas por el usuario (sin resultados
 * efímeros de búsqueda).
 */
export function getPdfAnnotations() {
  return annotations.filter((annotation) => annotation?.source !== "search");
}

/**
 * Elimina una anotación o todas las piezas de una misma selección PDF.
 * Persiste el resultado en el almacenamiento del documento activo.
 */
export function removePdfAnnotations(target) {
  const id = typeof target === "string" ? target : target?.id;
  let selectionId = typeof target === "object" ? target?.selectionId : null;

  if (!selectionId && id) {
    const found = annotations.find(
      (annotation) => annotation?.source !== "search" && annotation?.id === id,
    );
    selectionId = found?.selectionId ?? null;
  }

  if (!id && !selectionId) return 0;

  let removed = 0;
  for (let i = annotations.length - 1; i >= 0; i--) {
    const annotation = annotations[i];
    if (!annotation || annotation.source === "search") continue;
    const matchesId = Boolean(id) && annotation.id === id;
    const matchesSelection = Boolean(selectionId) && annotation.selectionId === selectionId;
    if (!matchesId && !matchesSelection) continue;
    annotations.splice(i, 1);
    removed++;
  }

  if (removed > 0) {
    saveActiveAnnotations(annotations);
    document.dispatchEvent(new CustomEvent("kreader:annotations-changed"));
  }
  return removed;
}
