/**
 * Punto de entrada de lectura en voz alta: construye caché de voces, cliente
 * del worker, reproductor Web Audio y respaldo SpeechSynthesis.
 */

import { createTtsVoiceCache } from "./ttsVoiceCache.js";
import { createTtsWorkerClient } from "./ttsWorkerClient.js";
import { createTtsPlayer } from "./ttsPlayer.js";
import { createSystemSpeaker } from "./ttsSystemSpeaker.js";
import { createTtsController } from "./ttsController.js";

export function initTts({
  root = document.getElementById("tts-panel"),
  toggleButton = document.querySelector(".toolbar__button--tts"),
  voiceCache = createTtsVoiceCache(),
  workerClient = createTtsWorkerClient(),
  player = createTtsPlayer(),
  systemSpeaker = createSystemSpeaker(),
  ...controllerOptions
} = {}) {
  const controller = createTtsController({
    root,
    toggleButton,
    voiceCache,
    workerClient,
    player,
    systemSpeaker,
    ...controllerOptions,
  });
  return { voiceCache, workerClient, player, systemSpeaker, controller };
}

export { createTtsController } from "./ttsController.js";
export { createTtsHighlighter, TTS_HIGHLIGHT_NAME } from "./ttsHighlighter.js";
export {
  advanceRendererPage,
  createNarrationChunk,
  getNarrationPage,
  getNarrationTotalPages,
} from "./ttsNarration.js";
export {
  buildDomTextMap,
  createDomRangesForSpan,
  createPlainTextMap,
  findFragmentRange,
  findSelectionStartIndex,
  sliceTextMap,
} from "./ttsTextMap.js";
export {
  createTtsVoiceCache,
  TTS_VOICE_CACHE_NAME,
  resolveVoiceAssetUrls,
} from "./ttsVoiceCache.js";
export { createTtsWorkerClient, resolveTtsRuntimeBaseUrl } from "./ttsWorkerClient.js";
export { createTtsPlayer } from "./ttsPlayer.js";
export { createSystemSpeaker, isSystemSpeechSupported } from "./ttsSystemSpeaker.js";
export { splitTtsText, normalizeTtsText, getPreviewText } from "./ttsText.js";
export { detectTtsLanguage, normalizeTtsLanguage, getLanguageBase } from "./ttsLanguage.js";
export {
  captureTtsSource,
  extractHtmlText,
  extractPdfPageText,
  extractEpubSectionText,
  getSelectionText,
  joinPdfTextItems,
} from "./ttsExtractor.js";
export {
  TTS_CATALOG,
  TTS_DEFAULT_VOICE_ID,
  TTS_LANGUAGES,
  TTS_LANGUAGES_ORDER,
  TTS_RUNTIME_VERSION,
  describeVoiceLicense,
  formatVoiceSize,
  getDefaultTtsVoiceForLanguage,
  getTtsVoice,
  getTtsVoicesForLanguage,
} from "./ttsCatalog.js";
