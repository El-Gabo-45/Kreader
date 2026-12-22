/**
 * Punto de entrada de diccionarios: construye almacén, servicio y controlador.
 */

import { createDictionaryStore } from "./dictionaryStore.js";
import { createDictionaryService } from "./dictionaryService.js";
import { createDictionaryController } from "./dictionaryController.js";

export function initDictionary({
  store = createDictionaryStore(),
  service = createDictionaryService({ store }),
  root = document.getElementById("dictionary-panel"),
  toggleButton = document.querySelector(".toolbar__button--dictionary"),
  ...controllerOptions
} = {}) {
  const controller = createDictionaryController({
    service,
    root,
    toggleButton,
    ...controllerOptions,
  });
  return { store, service, controller };
}

export { createDictionaryStore } from "./dictionaryStore.js";
export { createDictionaryService } from "./dictionaryService.js";
export { createDictionaryController } from "./dictionaryController.js";
export { DictionaryError } from "./dictionaryError.js";
export {
  DICTIONARY_FORMATS,
  DICTIONARY_FORMAT_LABELS,
  DICTIONARY_FILE_ACCEPT,
  getFormatLabel,
  normalizeLookupKey,
  createLookupQuery,
  cleanLookupQuery,
} from "./dictionaryModel.js";
export { parseDictionaryFile, parseDictionaryZip } from "./dictionaryParser.js";
