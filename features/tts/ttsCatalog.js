/**
 * Catálogo de voces Piper locales para el motor sherpa-onnx WASM.
 *
 * Cada voz se descarga bajo demanda desde el bundle preparado en `public/`
 * (`npm run prepare:tts-assets`). Las licencias se revisaron en el MODEL_CARD
 * del modelo original; cualquier voz nueva debe añadirse con su licencia.
 */

export const TTS_RUNTIME_VERSION = "2.0.4";

export const TTS_DEFAULT_VOICE_ID = "es-ES-davefx-medium";

export const TTS_LANGUAGES_ORDER = ["es-ES", "es-MX", "en-US", "de-DE", "fr-FR"];

export const TTS_CATALOG = [
  {
    id: "es-ES-davefx-medium",
    name: "David",
    language: "es-ES",
    languageLabel: "Español (España)",
    quality: "Media",
    qualityLevel: "medium",
    sampleRate: 22050,
    speakers: 1,
    sizeMB: 21,
    phonemeVoice: "es",
    inference: { noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 },
    license: {
      name: "CC0 1.0",
      url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    dataset: {
      name: "NabuCasa voice-datasets",
      url: "https://github.com/NabuCasa/voice-datasets",
    },
    releaseAsset: "vits-piper-es_ES-davefx-medium-int8.tar.bz2",
    modelPath: "tts-models/es-ES-davefx-medium/model.onnx",
    tokensPath: "tts-models/es-ES-davefx-medium/tokens.txt",
  },
  {
    id: "es-ES-carlfm-x-low",
    name: "CarlFM (rápida)",
    language: "es-ES",
    languageLabel: "Español (España)",
    quality: "Rápida (x_low)",
    qualityLevel: "x_low",
    sampleRate: 16000,
    speakers: 1,
    sizeMB: 13,
    phonemeVoice: "es",
    inference: { noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 },
    license: {
      name: "Dominio público",
      url: "https://github.com/carlfm01/my-speech-datasets",
    },
    dataset: {
      name: "carlfm01/my-speech-datasets",
      url: "https://github.com/carlfm01/my-speech-datasets",
    },
    releaseAsset: "vits-piper-es_ES-carlfm-x_low-int8.tar.bz2",
    modelPath: "tts-models/es-ES-carlfm-x-low/model.onnx",
    tokensPath: "tts-models/es-ES-carlfm-x-low/tokens.txt",
  },
  {
    id: "es-MX-ald-medium",
    name: "Ald",
    language: "es-MX",
    languageLabel: "Español (México)",
    quality: "Media",
    qualityLevel: "medium",
    sampleRate: 22050,
    speakers: 1,
    sizeMB: 21,
    phonemeVoice: "es-419",
    inference: { noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 },
    license: {
      name: "Unlicense",
      url: "https://unlicense.org/",
    },
    dataset: {
      name: "Ald Mexican Spanish speech dataset",
      url: "https://huggingface.co/datasets/rmcpantoja/Ald_Mexican_Spanish_speech_dataset",
    },
    releaseAsset: "vits-piper-es_MX-ald-medium-int8.tar.bz2",
    modelPath: "tts-models/es-MX-ald-medium/model.onnx",
    tokensPath: "tts-models/es-MX-ald-medium/tokens.txt",
  },
  {
    id: "en-US-libritts-r-medium",
    name: "LibriTTS-R (904 voces)",
    language: "en-US",
    languageLabel: "English (United States)",
    quality: "Media",
    qualityLevel: "medium",
    sampleRate: 22050,
    speakers: 904,
    defaultSpeaker: 0,
    sizeMB: 23,
    phonemeVoice: "en-us",
    inference: { noiseScale: 0.333, noiseScaleW: 0.333, lengthScale: 1 },
    license: {
      name: "CC BY 4.0",
      url: "https://creativecommons.org/licenses/by/4.0/",
    },
    dataset: {
      name: "LibriTTS-R (OpenSLR 141)",
      url: "https://www.openslr.org/141/",
    },
    releaseAsset: "vits-piper-en_US-libritts_r-medium-int8.tar.bz2",
    modelPath: "tts-models/en-US-libritts-r-medium/model.onnx",
    tokensPath: "tts-models/en-US-libritts-r-medium/tokens.txt",
  },
  {
    id: "de-DE-thorsten-medium",
    name: "Thorsten",
    language: "de-DE",
    languageLabel: "Deutsch",
    quality: "Media",
    qualityLevel: "medium",
    sampleRate: 22050,
    speakers: 1,
    sizeMB: 21,
    phonemeVoice: "de",
    inference: { noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 },
    license: {
      name: "CC0 1.0",
      url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    dataset: {
      name: "Thorsten-Voice",
      url: "https://github.com/thorstenMueller/Thorsten-Voice",
    },
    releaseAsset: "vits-piper-de_DE-thorsten-medium-int8.tar.bz2",
    modelPath: "tts-models/de-DE-thorsten-medium/model.onnx",
    tokensPath: "tts-models/de-DE-thorsten-medium/tokens.txt",
  },
  {
    id: "fr-FR-siwis-medium",
    name: "Siwis",
    language: "fr-FR",
    languageLabel: "Français",
    quality: "Media",
    qualityLevel: "medium",
    sampleRate: 22050,
    speakers: 1,
    sizeMB: 21,
    phonemeVoice: "fr",
    inference: { noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 },
    license: {
      name: "CC BY 4.0",
      url: "https://creativecommons.org/licenses/by/4.0/",
    },
    dataset: {
      name: "SIWIS French Speech Synthesis Database",
      url: "https://datashare.ed.ac.uk/handle/10283/2353",
    },
    releaseAsset: "vits-piper-fr_FR-siwis-medium-int8.tar.bz2",
    modelPath: "tts-models/fr-FR-siwis-medium/model.onnx",
    tokensPath: "tts-models/fr-FR-siwis-medium/tokens.txt",
  },
];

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
