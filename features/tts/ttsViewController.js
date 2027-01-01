import { t } from "../../shared/i18n/index.js";
import {
  TTS_ENGINE_PREFERENCES,
  TTS_SPEED_MAX,
  TTS_SPEED_MIN,
  formatSpeedLabel,
} from "./ttsModel.js";
import { TTS_LANGUAGES, formatVoiceSize, getTtsVoicesForLanguage } from "./ttsCatalog.js";
import {
  formatLanguageLabel,
  formatLicenseName,
  formatQualityLabel,
  systemVoiceValue,
} from "./ttsFormatters.js";
import { getPreviewText } from "./ttsText.js";

export function createTtsViewController({
  elements,
  state,
  voiceCache,
  currentMode,
  currentVoice,
  effectiveVoice,
  effectiveLanguage,
  systemVoicesForLanguage,
  resolveSystemVoice,
}) {
  const displayedVoice = typeof effectiveVoice === "function" ? effectiveVoice : currentVoice;
  const displayedLanguage =
    typeof effectiveLanguage === "function"
      ? effectiveLanguage
      : () => displayedVoice()?.language || TTS_LANGUAGES[0]?.code || "es-ES";
  function renderStatus() {
    const node = elements.status;
    if (!node) return;
    if (!state.status) {
      node.hidden = true;
      node.textContent = "";
      delete node.dataset.state;
      return;
    }
    node.hidden = false;
    node.dataset.state = state.status.type;
    node.textContent = state.status.text;
  }

  function renderSource() {
    const source = state.source;
    const hasText = Boolean(source?.text);
    if (elements.sourceLabel) {
      elements.sourceLabel.textContent =
        source?.label || (hasText ? t("tts.currentText") : t("tts.noDocument"));
    }
    if (elements.preview) {
      const preview = getPreviewText(source?.text || "", 360);
      elements.preview.textContent = preview || t("tts.openDocumentHint");
      elements.preview.classList.toggle("tts-preview--empty", !preview);
    }
  }

  function renderVoiceMeta() {
    const node = elements.voiceMeta;
    if (!node) return;
    const mode = currentMode();
    const voice = displayedVoice();
    node.removeAttribute("title");
    if (mode === "system") {
      const chosen = resolveSystemVoice(displayedLanguage());
      node.textContent = chosen
        ? t("tts.systemVoiceNamed", {
            name: chosen.name || t("tts.voiceName"),
            lang: chosen.lang ? ` (${chosen.lang})` : "",
          })
        : t("tts.systemVoiceDefault");
      return;
    }
    if (!voice) {
      node.textContent = t("tts.noVoicesForLanguage");
      return;
    }
    const parts = [
      formatLanguageLabel(voice),
      formatQualityLabel(voice.quality),
      formatVoiceSize(voice),
      voice.license?.name ? t("tts.license", { name: formatLicenseName(voice.license) }) : null,
      state.cache.voiceId === voice.id && state.cache.cached ? t("tts.cached") : null,
    ].filter(Boolean);
    node.textContent = parts.join(" · ");
    if (voice.dataset?.name) {
      node.title = t("tts.dataset", {
        name: voice.dataset.name,
        url: voice.dataset.url ? ` (${voice.dataset.url})` : "",
      });
    }
  }

  function renderEngineHint() {
    const node = elements.engineHint;
    if (!node) return;
    const mode = currentMode();
    let text;
    if (mode === "piper") {
      text = t("tts.engineHintLocal");
    } else if (mode === "system") {
      text =
        state.settings.engine === "auto"
          ? t("tts.engineHintUnavailable")
          : t("tts.engineHintSystem");
    } else {
      text = t("tts.unsupported");
    }
    node.textContent = text;
  }

  function renderControls() {
    const phase = state.phase;
    if (elements.play) {
      elements.play.disabled =
        phase === "loading" || phase === "synthesizing" || phase === "playing";
      elements.play.setAttribute("aria-busy", String(phase === "loading"));
    }
    if (elements.pause) {
      elements.pause.disabled = !(phase === "playing" || phase === "synthesizing");
    }
    if (elements.resume) elements.resume.disabled = phase !== "paused";
    if (elements.stop) elements.stop.disabled = phase === "idle";
  }

  function renderProgress() {
    const total = state.fragments.length;
    const active = state.phase !== "idle" && state.phase !== "paused";
    if (elements.progressWrap) {
      elements.progressWrap.hidden = state.phase === "idle" && total === 0;
    }
    if (elements.progress) {
      const max = total > 0 ? total : 1;
      const value = total > 0 ? Math.min(state.fragmentIndex, total) : 0;
      elements.progress.max = max;
      elements.progress.value = active || state.phase === "paused" ? value : 0;
    }
    let label = "";
    if (state.phase === "loading") {
      label = t("tts.preparingVoice");
    } else if (total > 0) {
      const position = Math.min(state.fragmentIndex + 1, total);
      if (state.phase === "synthesizing") label = t("tts.synthesizingPhrase", { position, total });
      else if (state.phase === "playing") label = t("tts.readingPhrase", { position, total });
      else if (state.phase === "paused") label = t("tts.pausedPhrase", { position, total });
    }
    if (elements.progressLabel) elements.progressLabel.textContent = label;
    if (elements.currentFragment) {
      const fragment =
        state.phase !== "idle" && total > 0 ? state.fragments[state.fragmentIndex] || "" : "";
      if (fragment) {
        elements.currentFragment.hidden = false;
        elements.currentFragment.textContent = t("tts.quote", { text: fragment });
      } else {
        elements.currentFragment.hidden = true;
        elements.currentFragment.textContent = "";
      }
    }
  }

  function renderCacheUi() {
    const mode = currentMode();
    const voice = displayedVoice();
    const isPiper = mode === "piper" && Boolean(voice);
    const cache = state.cache;
    const matches = isPiper && cache.voiceId === voice.id;

    if (elements.download) {
      elements.download.hidden = !isPiper;
      if (isPiper) {
        const busy = matches && (cache.checking || cache.downloading);
        elements.download.disabled = Boolean(busy || (matches && cache.cached));
        elements.download.setAttribute("aria-busy", String(Boolean(matches && cache.downloading)));
        if (matches && cache.downloading) {
          const percent = cache.progress?.percent;
          elements.download.textContent =
            percent == null
              ? t("tts.downloadingVoice")
              : t("tts.downloadingVoicePercent", { percent });
        } else if (matches && cache.checking) {
          elements.download.textContent = t("tts.checkingCache");
        } else if (matches && cache.cached) {
          elements.download.textContent = t("tts.voiceInCache");
        } else {
          elements.download.textContent = t("tts.downloadVoiceSize", {
            size: formatVoiceSize(voice),
          });
        }
      } else {
        elements.download.disabled = true;
        elements.download.removeAttribute("aria-busy");
      }
    }

    if (elements.clearCache) {
      elements.clearCache.hidden = !(isPiper && matches && cache.cached && !cache.downloading);
      elements.clearCache.disabled = Boolean(matches && cache.downloading);
    }
  }

  function syncUi() {
    renderStatus();
    renderSource();
    renderVoiceMeta();
    renderEngineHint();
    renderCacheUi();
    renderControls();
    renderProgress();
  }

  function populateLanguageOptions() {
    if (!elements.language) return;
    elements.language.replaceChildren();
    for (const language of TTS_LANGUAGES) {
      const option = document.createElement("option");
      option.value = language.code;
      option.textContent = formatLanguageLabel(language);
      elements.language.append(option);
    }
  }

  function getEngineLabels() {
    return {
      auto: t("tts.autoEngine"),
      piper: t("tts.localEngine"),
      system: t("tts.systemEngine"),
    };
  }

  function updateEngineOptionLabels() {
    if (!elements.engine) return;
    const labels = getEngineLabels();
    for (const option of Array.from(elements.engine.options)) {
      option.textContent = labels[option.value] || option.value;
    }
  }

  function populateEngineOptions() {
    if (!elements.engine || elements.engine.options.length > 0) return;
    const labels = getEngineLabels();
    for (const value of TTS_ENGINE_PREFERENCES) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labels[value] || value;
      elements.engine.append(option);
    }
  }

  function resetCacheState() {
    state.cache = {
      voiceId: null,
      cached: false,
      checking: false,
      downloading: false,
      progress: null,
    };
  }

  function scheduleCacheCheck(voice) {
    if (!voice) {
      resetCacheState();
      renderCacheUi();
      renderVoiceMeta();
      return;
    }
    if (state.cache.voiceId === voice.id && (state.cache.checking || state.cache.downloading)) {
      renderCacheUi();
      renderVoiceMeta();
      return;
    }
    const voiceId = voice.id;
    state.cache = {
      voiceId,
      cached: false,
      checking: true,
      downloading: false,
      progress: null,
    };
    renderCacheUi();
    renderVoiceMeta();
    Promise.resolve()
      .then(() => voiceCache.has(voice))
      .then((cached) => {
        if (state.cache.voiceId !== voiceId || state.cache.downloading) return;
        state.cache.checking = false;
        state.cache.cached = Boolean(cached);
        renderCacheUi();
        renderVoiceMeta();
        renderControls();
      })
      .catch(() => {
        if (state.cache.voiceId !== voiceId) return;
        state.cache.checking = false;
        state.cache.cached = false;
        renderCacheUi();
        renderVoiceMeta();
      });
  }

  function renderVoiceOptions() {
    populateEngineOptions();
    if (elements.engine) elements.engine.value = state.settings.engine;

    const language = displayedLanguage();
    const voice = displayedVoice();

    if (elements.language) elements.language.value = language;
    if (elements.speed) {
      elements.speed.min = String(TTS_SPEED_MIN);
      elements.speed.max = String(TTS_SPEED_MAX);
      elements.speed.step = "0.1";
      elements.speed.value = String(state.settings.speed);
    }
    if (elements.speedOutput) {
      elements.speedOutput.textContent = formatSpeedLabel(state.settings.speed);
    }

    const mode = currentMode();
    if (elements.voice) {
      elements.voice.replaceChildren();
      if (mode === "system") {
        const pool = systemVoicesForLanguage(language);
        if (pool.length === 0) {
          const option = document.createElement("option");
          option.value = "";
          option.textContent = t("tts.defaultSystemVoice");
          elements.voice.append(option);
          elements.voice.disabled = true;
        } else {
          elements.voice.disabled = false;
          for (const item of pool) {
            const option = document.createElement("option");
            option.value = systemVoiceValue(item);
            option.textContent = t("tts.voiceOption", {
              name: item.name || t("tts.voiceName"),
              lang: item.lang ? ` (${item.lang})` : "",
            });
            elements.voice.append(option);
          }
          const selected = resolveSystemVoice(language);
          if (selected) elements.voice.value = systemVoiceValue(selected);
        }
      } else {
        const voices = getTtsVoicesForLanguage(language);
        elements.voice.disabled = voices.length === 0;
        for (const item of voices) {
          const option = document.createElement("option");
          option.value = item.id;
          option.textContent = t("tts.voiceOptionMeta", {
            name: item.name,
            quality: formatQualityLabel(item.quality),
          });
          elements.voice.append(option);
        }
        if (voice) elements.voice.value = voice.id;
      }
    }

    if (mode === "piper" && voice) scheduleCacheCheck(voice);
    else {
      resetCacheState();
      renderCacheUi();
      renderVoiceMeta();
    }
    syncUi();
  }

  return {
    renderStatus,
    renderSource,
    renderVoiceMeta,
    renderEngineHint,
    renderControls,
    renderProgress,
    renderCacheUi,
    syncUi,
    populateLanguageOptions,
    updateEngineOptionLabels,
    populateEngineOptions,
    renderVoiceOptions,
    resetCacheState,
    scheduleCacheCheck,
  };
}
