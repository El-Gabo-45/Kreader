/**
 * Arrastrar y soltar archivos sobre la biblioteca: contador de profundidad,
 * capa visual y captura de elementos soltados.
 */

import {
  captureDroppedItems,
  hasDraggedFiles,
} from "./librarySources.js";

export function createLibraryDragDrop({ view, elements, processDroppedItems }) {
  let dragDepth = 0;

  function updateDropOverlay() {
    elements.dropOverlay?.classList.toggle("library-drop-overlay--visible", dragDepth > 0);
  }

  function onRootDragEnter(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth += 1;
    updateDropOverlay();
  }

  function onRootDragOver(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }

  function onRootDragLeave(event) {
    if (!view.open || dragDepth <= 0) return;
    event.preventDefault?.();
    dragDepth = Math.max(0, dragDepth - 1);
    updateDropOverlay();
  }

  function onRootDrop(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth = 0;
    updateDropOverlay();
    const captured = captureDroppedItems(event.dataTransfer);
    void processDroppedItems(captured);
  }

  return {
    attach(root) {
      root.addEventListener("dragenter", onRootDragEnter);
      root.addEventListener("dragover", onRootDragOver);
      root.addEventListener("dragleave", onRootDragLeave);
      root.addEventListener("drop", onRootDrop);
    },
    reset() {
      dragDepth = 0;
      elements.dropOverlay?.classList.remove("library-drop-overlay--visible");
    },
  };
}
