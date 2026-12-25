/**
 * Catálogo de voces Piper locales para el motor sherpa-onnx WASM.
 *
 * Cada voz se descarga bajo demanda desde el bundle preparado en `public/`
 * (`npm run prepare:tts-assets`). Las licencias se revisaron en el MODEL_CARD
 * del modelo original; cualquier voz nueva debe añadirse con su licencia.
 */

import { TTS_CATALOG } from "./ttsCatalogData.js";

export { TTS_CATALOG };

export const TTS_RUNTIME_VERSION = "2.0.4";

export const TTS_DEFAULT_VOICE_ID = "es-ES-davefx-medium";

export const TTS_LANGUAGES_ORDER = [...new Set(TTS_CATALOG.map((voice) => voice.language))];

export const TTS_LANGUAGES = TTS_LANGUAGES_ORDER.map((code) => {
  const voice = TTS_CATALOG.find((item) => item.language === code);
  return {
    code,
    label: voice?.languageLabel || code,
  };
});

export function getTtsVoice(voiceId) {
  return TTS_CATALOG.find((voice) => voice.id === voiceId) || null;
}

export function getTtsVoicesForLanguage(language) {
  return TTS_CATALOG.filter((voice) => voice.language === language);
}

export function getDefaultTtsVoiceForLanguage(language) {
  const voices = getTtsVoicesForLanguage(language);
  return voices.find((voice) => voice.id === TTS_DEFAULT_VOICE_ID) || voices[0] || null;
}

export function formatVoiceSize(voice) {
  return `~${voice.sizeMB} MB`;
}

export function describeVoiceLicense(voice) {
  return `${voice.license.name} · ${formatVoiceSize(voice)}`;
}
