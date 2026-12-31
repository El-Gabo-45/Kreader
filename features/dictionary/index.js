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

/**
 * Programa la precarga solo cuando la interfaz ya está pintada y el hilo
 * principal está libre. No debe ejecutarse durante el arranque inicial.
 */
export function scheduleDictionaryPrewarm(service, { delay = 900 } = {}) {
  if (typeof service?.prewarm !== "function") return;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    Promise.resolve(service.prewarm()).catch(() => {});
  };
  const scheduleIdle = () => {
    if (typeof globalThis.requestIdleCallback === "function") {
      globalThis.requestIdleCallback(start, { timeout: 4000 });
    } else {
      setTimeout(start, 250);
    }
  };
  const afterPaint = () => {
    setTimeout(scheduleIdle, delay);
  };
  if (typeof globalThis.requestAnimationFrame === "function") {
    globalThis.requestAnimationFrame(afterPaint);
  } else {
    setTimeout(afterPaint, 0);
  }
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
