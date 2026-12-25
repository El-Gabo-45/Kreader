/**
 * Descarga manual y eliminación de voces Piper en la caché local, con
 * progreso reflejado en el estado del panel TTS.
 */

import { formatCacheProgress, formatVoiceName } from "./ttsFormatters.js";
import { t } from "../../shared/i18n/index.js";

export function createTtsVoiceActions({
  state,
  voiceCache,
  currentVoice,
  currentMode,
  setStatus,
  syncUi,
  renderCacheUi,
  renderControls,
}) {
  async function downloadSelectedVoice() {
    const voice = currentVoice();
    if (!voice || currentMode() !== "piper") return false;
    if (state.cache.voiceId === voice.id && state.cache.downloading) return false;

    let alreadyCached = false;
    try {
      alreadyCached = await voiceCache.has(voice);
    } catch {
      alreadyCached = false;
    }
    if (alreadyCached) {
      if (state.cache.voiceId === voice.id) {
        state.cache.downloading = false;
        state.cache.checking = false;
        state.cache.cached = true;
        state.cache.progress = null;
      }
      setStatus("info", t("tts.voiceAlreadyCached", { name: formatVoiceName(voice) }));
      syncUi();
      return true;
    }

    const voiceId = voice.id;
    state.cache = {
      voiceId,
      cached: false,
      checking: false,
      downloading: true,
      progress: null,
    };
    setStatus("info", t("tts.downloadingVoiceSimple", { name: formatVoiceName(voice) }));
    syncUi();

    try {
      await voiceCache.load(voice, {
        onProgress: (progress) => {
          if (state.cache.voiceId !== voiceId) return;
          state.cache.progress = progress;
          setStatus("info", formatCacheProgress(voice, progress));
          renderCacheUi();
          renderControls();
        },
      });
      if (state.cache.voiceId === voiceId) {
        state.cache.downloading = false;
        state.cache.checking = false;
        state.cache.cached = true;
        state.cache.progress = null;
        setStatus("success", t("tts.voiceDownloaded", { name: formatVoiceName(voice) }));
      }
      syncUi();
      return true;
    } catch (error) {
      if (state.cache.voiceId === voiceId) {
        state.cache.downloading = false;
        state.cache.checking = false;
        state.cache.cached = false;
        state.cache.progress = null;
      }
      setStatus(
        "error",
        t("tts.voiceDownloadFailed", {
          detail: error?.message || t("tts.unknownError"),
        }),
      );
      syncUi();
      return false;
    }
  }

  async function removeSelectedVoiceFromCache() {
    const voice = currentVoice();
    if (!voice || currentMode() !== "piper") return false;
    if (state.cache.voiceId === voice.id && state.cache.downloading) return false;
    try {
      await voiceCache.delete(voice);
      if (state.cache.voiceId === voice.id) {
        state.cache.cached = false;
        state.cache.checking = false;
        state.cache.progress = null;
      }
      setStatus("info", t("tts.voiceRemoved", { name: formatVoiceName(voice) }));
      syncUi();
      return true;
    } catch (error) {
      setStatus(
        "error",
        t("tts.voiceRemoveFailed", {
          detail: error?.message || t("tts.unknownError"),
        }),
      );
      syncUi();
      return false;
    }
  }

  return {
    downloadSelectedVoice,
    removeSelectedVoiceFromCache,
  };
}
