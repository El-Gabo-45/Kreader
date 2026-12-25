/**
 * Contexto de voces TTS: voz Piper activa, idioma efectivo, voces del sistema
 * y modo de motor resuelto para la configuración actual.
 */

import { TTS_LANGUAGES } from "./ttsCatalog.js";
import {
  pickSystemVoice,
  resolveTtsEngineMode,
  selectPiperVoice,
} from "./ttsModel.js";

export function createTtsVoiceContext({ state, systemSpeaker, detectSupport }) {
  function currentVoice() {
    return selectPiperVoice(state.settings.voiceId);
  }

  function currentLanguage() {
    return currentVoice()?.language || TTS_LANGUAGES[0]?.code || "es-ES";
  }

  function getSystemVoices() {
    try {
      const voices = systemSpeaker.getVoices?.();
      return Array.isArray(voices) ? voices : [];
    } catch {
      return [];
    }
  }

  function systemVoicesForLanguage(language) {
    const voices = getSystemVoices();
    if (voices.length === 0) return [];
    const normalized = String(language || "").toLowerCase();
    const exact = voices.filter((voice) => String(voice.lang || "").toLowerCase() === normalized);
    if (exact.length > 0) return exact;
    const base = normalized.split("-")[0];
    const family = voices.filter(
      (voice) =>
        String(voice.lang || "")
          .toLowerCase()
          .split("-")[0] === base,
    );
    return family.length > 0 ? family : voices;
  }

  function resolveSystemVoice(language = currentLanguage()) {
    const pool = systemVoicesForLanguage(language);
    return pickSystemVoice(pool, {
      voiceURI: state.settings.systemVoiceURI,
      language,
    });
  }

  function localSupported() {
    if (state.localFailure) return false;
    try {
      return Boolean(detectSupport?.());
    } catch {
      return false;
    }
  }

  function currentMode() {
    return resolveTtsEngineMode(state.settings.engine, {
      localSupported: localSupported(),
      systemSupported: Boolean(systemSpeaker.supported),
    });
  }

  return {
    currentVoice,
    currentLanguage,
    getSystemVoices,
    systemVoicesForLanguage,
    resolveSystemVoice,
    localSupported,
    currentMode,
  };
}
