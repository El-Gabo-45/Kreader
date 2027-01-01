/**
 * Contexto de voces TTS: voz Piper activa, idioma efectivo, voces del sistema
 * y modo de motor resuelto para la configuración actual.
 */

import { TTS_CATALOG, TTS_LANGUAGES, getDefaultTtsVoiceForLanguage } from "./ttsCatalog.js";
import { pickSystemVoice, resolveTtsEngineMode, selectPiperVoice } from "./ttsModel.js";
import { getLanguageBase, normalizeTtsLanguage } from "./ttsLanguage.js";

export function createTtsVoiceContext({ state, systemSpeaker, detectSupport }) {
  function currentVoice() {
    return selectPiperVoice(state.settings.voiceId);
  }

  function currentLanguage() {
    return currentVoice()?.language || TTS_LANGUAGES[0]?.code || "es-ES";
  }

  function hasActiveDetectedLanguage() {
    return Boolean(state.language && state.phase !== "idle");
  }

  function effectiveLanguage() {
    if (!hasActiveDetectedLanguage()) return currentLanguage();
    return normalizeTtsLanguage(state.language, currentLanguage());
  }

  function effectiveVoice() {
    if (!hasActiveDetectedLanguage()) return currentVoice();
    return voiceForLanguage(state.language);
  }

  /**
   * Devuelve la voz Piper adecuada para un idioma detectado. Si el usuario ya
   * eligió una voz de esa misma familia (es-MX frente a es-ES), se respeta su
   * elección; si el texto está en otro idioma, se usa la voz por defecto de
   * ese idioma sin modificar las preferencias guardadas.
   */
  function voiceForLanguage(language) {
    const selected = currentVoice();
    const fallbackLanguage = selected?.language || TTS_LANGUAGES[0]?.code || "es-ES";
    const code = normalizeTtsLanguage(language || fallbackLanguage, fallbackLanguage);
    const base = getLanguageBase(code);
    if (selected && base && getLanguageBase(selected.language) === base) return selected;
    const exact = getDefaultTtsVoiceForLanguage(code);
    if (exact) return exact;
    const familyVoice = TTS_CATALOG.find(
      (voice) => base && getLanguageBase(voice.language) === base,
    );
    return familyVoice || selected;
  }

  function getSystemVoices() {
    try {
      const voices = systemSpeaker.getVoices?.();
      return Array.isArray(voices) ? voices : [];
    } catch {
      return [];
    }
  }

  function matchingSystemVoices(language) {
    const voices = getSystemVoices();
    if (voices.length === 0) return [];
    const normalized = String(language || "").toLowerCase();
    if (!normalized) return [];
    const exact = voices.filter((voice) => String(voice.lang || "").toLowerCase() === normalized);
    if (exact.length > 0) return exact;
    const base = normalized.split("-")[0];
    return voices.filter(
      (voice) =>
        String(voice.lang || "")
          .toLowerCase()
          .split("-")[0] === base,
    );
  }

  function systemVoicesForLanguage(language) {
    const voices = getSystemVoices();
    if (voices.length === 0) return [];
    const matches = matchingSystemVoices(language);
    return matches.length > 0 ? matches : voices;
  }

  /**
   * Resuelve la voz y el idioma efectivos para SpeechSynthesis. Solo usa el
   * idioma detectado cuando existe una voz instalada para él; si no, conserva
   * la selección manual o la primera voz disponible para evitar que el
   * navegador falle con "language-unavailable"/"voice-unavailable".
   */
  function resolveSystemSpeech(language = currentLanguage()) {
    const manualLanguage = normalizeTtsLanguage(currentLanguage(), currentLanguage());
    const requested = normalizeTtsLanguage(language || manualLanguage, manualLanguage);
    const voices = getSystemVoices();
    const manualVoice =
      voices.find((voice) => voice.voiceURI === state.settings.systemVoiceURI) || null;
    const requestedMatches = matchingSystemVoices(requested);
    if (requestedMatches.length > 0) {
      const saved =
        manualVoice && requestedMatches.includes(manualVoice) ? manualVoice : null;
      const voice = pickSystemVoice(requestedMatches, {
        voiceURI: saved?.voiceURI || "",
        language: requested,
      });
      return { voice, language: voice?.lang || requested };
    }
    const manualMatches = matchingSystemVoices(manualLanguage);
    if (manualVoice && (manualMatches.length === 0 || manualMatches.includes(manualVoice))) {
      return { voice: manualVoice, language: manualVoice.lang || manualLanguage };
    }
    if (manualMatches.length > 0) {
      const voice = pickSystemVoice(manualMatches, { language: manualLanguage });
      return { voice, language: voice?.lang || manualLanguage };
    }
    if (voices.length > 0) {
      const voice = voices[0];
      return { voice, language: voice.lang || manualLanguage };
    }
    return { voice: null, language: manualLanguage };
  }

  function resolveSystemVoice(language = currentLanguage()) {
    return resolveSystemSpeech(language).voice;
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
    voiceForLanguage,
    effectiveVoice,
    currentLanguage,
    effectiveLanguage,
    getSystemVoices,
    systemVoicesForLanguage,
    resolveSystemSpeech,
    resolveSystemVoice,
    localSupported,
    currentMode,
  };
}
