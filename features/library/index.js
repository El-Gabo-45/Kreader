/**
 * Punto de entrada de la biblioteca: construye almacén, servicio y controlador.
 */

import { createLibraryStore } from "./libraryStore.js";
import { createLibraryService } from "./libraryService.js";
import { createLibraryController } from "./libraryController.js";

export function initLibrary({
  store = createLibraryStore(),
  service = null,
  getInspectOptions = null,
  root = document.getElementById("library-view"),
  toggleButton = document.querySelector(".toolbar__button--library"),
  onOpenBook = null,
  ...controllerOptions
} = {}) {
  const libraryStore = store;
  const resolvedService =
    service || createLibraryService({ store: libraryStore, getInspectOptions });
  const controller = createLibraryController({
    service: resolvedService,
    root,
    toggleButton,
    onOpenBook,
    ...controllerOptions,
  });
  return { store: libraryStore, service: resolvedService, controller };
}

export { createLibraryStore } from "./libraryStore.js";
export { createLibraryService, LibraryError } from "./libraryService.js";
export { createLibraryController } from "./libraryController.js";
export { SUPPORTED_FORMATS, getFormatForFileName, isSupportedBookName } from "./libraryModel.js";
