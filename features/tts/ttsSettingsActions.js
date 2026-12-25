/**
 * Acciones de configuración del panel TTS: cambio de idioma, voz Piper, voz
 * del sistema, motor y velocidad, reiniciando la síntesis si está activa.
 */

import {
  TTS_ENGINE_PREFERENCES,
  clampTtsSpeed,
  formatSpeedLabel,
} from "./ttsModel.js";
import { getDefaultTtsVoiceForLanguage, getTtsVoice } from "./ttsCatalog.js";
import { t } from "../../shared/i18n/index.js";

export function createTtsSettingsActions({
  state,
  elements,
  persistSettings,
  setStatus,
  syncUi,
  renderVoiceOptions,
  haltPlayback,
  runSession,
  failSession,
  stop,
}) {
  function setLanguage(language) {
    const voice = getDefaultTtsVoiceForLanguage(language);
    if (!voice) return false;
    if (state.phase !== "idle") stop({ silent: true });
    state.settings.voiceId = voice.id;
    persistSettings();
    renderVoiceOptions();
    return true;
  }

  function setVoice(voiceId) {
    const voice = getTtsVoice(voiceId);
    if (!voice) return false;
    if (state.phase !== "idle") stop({ silent: true });
    state.settings.voiceId = voice.id;
    persistSettings();
    renderVoiceOptions();
    return true;
  }

  function setSystemVoice(voiceURI) {
    if (state.phase !== "idle") stop({ silent: true });
    state.settings.systemVoiceURI = String(voiceURI ?? "");
    persistSettings();
    renderVoiceOptions();
    return true;
  }

  function setEngine(engine) {
    if (!TTS_ENGINE_PREFERENCES.includes(engine)) return false;
    if (state.phase !== "idle") stop({ silent: true });
    state.settings.engine = engine;
    state.localFailure = false;
    state.activeEngine = null;
    persistSettings();
    renderVoiceOptions();
    return true;
  }

  function setSpeed(value) {
    const speed = clampTtsSpeed(value);
    const previous = state.settings.speed;
    state.settings.speed = speed;
    persistSettings();
    if (elements.speed) elements.speed.value = String(speed);
    if (elements.speedOutput) elements.speedOutput.textContent = formatSpeedLabel(speed);
    if (speed === previous) {
      syncUi();
      return speed;
    }

    const active =
      state.phase === "playing" || state.phase === "synthesizing" || state.phase === "paused";
    if (!active) {
      syncUi();
      return speed;
    }

    const wasPaused = state.phase === "paused";
    const engine = state.activeEngine;
    const fragments = state.fragments.slice();
    const index = state.fragmentIndex;
    haltPlayback();
    state.activeEngine = engine;
    state.fragments = fragments;
    state.fragmentIndex = index;

    if (wasPaused) {
      state.phase = "paused";
      state.needsResynth = true;
      setStatus("info", t("tts.speedChanged", { speed: formatSpeedLabel(speed) }));
      syncUi();
      return speed;
    }

    const token = state.sessionToken;
    state.phase = "synthesizing";
    syncUi();
    runSession(token).catch((error) => {
      if (token !== state.sessionToken) return;
      failSession(
        token,
        t("tts.readingFailed", {
          detail: error?.message || t("tts.unknownError"),
        }),
      );
    });
    return speed;
  }

  return {
    setLanguage,
    setVoice,
    setSystemVoice,
    setEngine,
    setSpeed,
  };
}
