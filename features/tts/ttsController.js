/**
 * Controlador de la lectura en voz alta: panel de controles, selección de
 * idioma/voz/velocidad, descarga bajo demanda de voces Piper, cola de
 * reproducción y respaldo con SpeechSynthesis.
 */

import {
  TTS_LANGUAGES,
  formatVoiceSize,
  getDefaultTtsVoiceForLanguage,
  getTtsVoice,
  getTtsVoicesForLanguage,
} from "./ttsCatalog.js";
import {
  TTS_ENGINE_PREFERENCES,
  TTS_SPEED_MAX,
  TTS_SPEED_MIN,
  clampTtsSpeed,
  detectLocalTtsSupport,
  formatBytes,
  formatSpeedLabel,
  loadTtsSettings,
  pickSystemVoice,
  resolveTtsEngineMode,
  saveTtsSettings,
  selectPiperVoice,
} from "./ttsModel.js";
import { captureTtsSource, isEpubRenderer } from "./ttsExtractor.js";
import { createTtsHighlighter } from "./ttsHighlighter.js";
import {
  advanceRendererPage,
  createNarrationChunk,
  getNarrationPage,
  getNarrationTotalPages,
} from "./ttsNarration.js";
import { createDomRangesForSpan, createPlainTextMap, findFragmentRange } from "./ttsTextMap.js";
import { getPreviewText, splitTtsText } from "./ttsText.js";
import { createTtsVoiceCache } from "./ttsVoiceCache.js";
import { createTtsWorkerClient } from "./ttsWorkerClient.js";
import { createTtsPlayer } from "./ttsPlayer.js";
import {
  formatCacheProgress,
  formatLanguageLabel,
  formatLicenseName,
  formatQualityLabel,
  formatVoiceName,
  systemVoiceValue,
} from "./ttsFormatters.js";
import { createTtsViewController } from "./ttsViewController.js";
import { createTtsPlaybackSession } from "./ttsPlaybackSession.js";
import { createTtsVoiceActions } from "./ttsVoiceActions.js";
import { createTtsSettingsActions } from "./ttsSettingsActions.js";
import { createTtsChunkContext } from "./ttsChunkContext.js";
import { createTtsSourcePreview } from "./ttsSourcePreview.js";
import { createTtsVoiceContext } from "./ttsVoiceContext.js";
import { createSystemSpeaker } from "./ttsSystemSpeaker.js";
import { getSelectionRange, isSelectionVisibleForRenderer } from "./ttsVisibility.js";
import { saveActiveReadingProgress } from "../../shared/storage/readingProgress.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";

export function createTtsController({
  root,
  toggleButton = document.querySelector(".toolbar__button--tts"),
  settingsStorage = typeof localStorage !== "undefined" ? localStorage : null,
  voiceCache = createTtsVoiceCache(),
  workerClient = createTtsWorkerClient(),
  player = createTtsPlayer(),
  systemSpeaker = createSystemSpeaker(),
  detectSupport = () => detectLocalTtsSupport(globalThis),
  getRenderer = () => null,
  splitText = splitTtsText,
  highlighter = createTtsHighlighter(),
} = {}) {
  if (!root) throw new Error(t("tts.needContainer"));

  const byId = (id) => root.querySelector(`#${id}`);
  const elements = {
    close: byId("tts-close"),
    status: byId("tts-status"),
    progressWrap: byId("tts-progress-wrap"),
    progress: byId("tts-progress"),
    progressLabel: byId("tts-progress-label"),
    currentFragment: byId("tts-current-fragment"),
    play: byId("tts-play-btn"),
    pause: byId("tts-pause-btn"),
    resume: byId("tts-resume-btn"),
    stop: byId("tts-stop-btn"),
    language: byId("tts-language-select"),
    voice: byId("tts-voice-select"),
    engine: byId("tts-engine-select"),
    speed: byId("tts-speed-input"),
    speedOutput: byId("tts-speed-output"),
    voiceMeta: byId("tts-voice-meta"),
    engineHint: byId("tts-engine-hint"),
    download: byId("tts-download-btn"),
    clearCache: byId("tts-clear-cache-btn"),
    sourceLabel: byId("tts-source-label"),
    preview: byId("tts-preview"),
  };

  const state = {
    open: false,
    settings: loadTtsSettings(settingsStorage),
    phase: "idle",
    activeEngine: null,
    localFailure: false,
    source: null,
    fragments: [],
    fragmentIndex: 0,
    fragmentMatches: [],
    chunk: null,
    continuous: false,
    status: null,
    sessionToken: 0,
    resumeGate: null,
    pausedWhilePlaying: false,
    needsResynth: false,
    playbackAbort: null,
    cache: {
      voiceId: null,
      cached: false,
      checking: false,
      downloading: false,
      progress: null,
    },
  };

  let unsubscribeVoices = () => {};

  function persistSettings() {
    saveTtsSettings(state.settings, settingsStorage);
  }

  const voiceContext = createTtsVoiceContext({
    state,
    systemSpeaker,
    detectSupport,
  });
  const {
    currentVoice,
    currentLanguage,
    systemVoicesForLanguage,
    resolveSystemVoice,
    currentMode,
  } = voiceContext;

  function setStatus(type, text) {
    state.status = text ? { type: type || "info", text: String(text) } : null;
    renderStatus();
  }

  const view = createTtsViewController({
    elements,
    state,
    voiceCache,
    currentMode,
    currentVoice,
    systemVoicesForLanguage,
    resolveSystemVoice,
  });
  const {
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
  } = view;

  const chunkContext = createTtsChunkContext({
    state,
    splitText,
    highlighter,
    renderSource,
  });
  const {
    splitChunkText,
    indexFragmentMatches,
    applyChunkState,
    clearNarrationHighlight,
    showFragmentHighlight,
    syncNarrationPosition,
  } = chunkContext;

  const sourcePreview = createTtsSourcePreview({
    state,
    getRenderer,
    renderSource,
  });
  const {
    getActiveSelectionRange,
    getRangeText,
    refreshSourcePreview,
    schedulePreviewRefresh,
    onPageSync,
    onDocumentScroll,
  } = sourcePreview;

  const session = createTtsPlaybackSession({
    state,
    elements,
    player,
    systemSpeaker,
    workerClient,
    voiceCache,
    getRenderer,
    currentVoice,
    currentLanguage,
    resolveSystemVoice,
    currentMode,
    splitChunkText,
    indexFragmentMatches,
    applyChunkState,
    clearNarrationHighlight,
    showFragmentHighlight,
    syncNarrationPosition,
    getActiveSelectionRange,
    getRangeText,
    setStatus,
    syncUi,
    renderSource,
    renderVoiceOptions,
  });
  const {
    clearResumeGate,
    haltPlayback,
    failSession,
    runSession,
    speakText,
    speakSelection,
    speakTerm,
    play,
    pause,
    resume,
    stop,
  } = session;

  const settingsActions = createTtsSettingsActions({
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
  });
  const { setLanguage, setVoice, setSystemVoice, setEngine, setSpeed } = settingsActions;

  const voiceActions = createTtsVoiceActions({
    state,
    voiceCache,
    currentVoice,
    currentMode,
    setStatus,
    syncUi,
    renderCacheUi,
    renderControls,
  });
  const { downloadSelectedVoice, removeSelectedVoiceFromCache } = voiceActions;

  function resetDocument() {
    stop({ silent: true });
    sourcePreview.invalidateSourcePreview();
    state.source = null;
    renderSource();
    if (state.open) void refreshSourcePreview();
  }

  async function open({ focus = true } = {}) {
    if (!state.open) {
      state.open = true;
      root.hidden = false;
      toggleButton?.setAttribute("aria-expanded", "true");
      toggleButton?.classList.add("toolbar__button--active");
      renderVoiceOptions();
      if (state.phase === "idle") void refreshSourcePreview();
      syncUi();
      if (focus) elements.play?.focus?.();
    }
    return true;
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    root.hidden = true;
    toggleButton?.setAttribute("aria-expanded", "false");
    toggleButton?.classList.remove("toolbar__button--active");
  }

  function toggle() {
    if (state.open) close();
    else void open();
  }

  function onToggleClick() {
    toggle();
  }

  function onCloseClick() {
    close();
  }

  function onDocumentKeyDown(event) {
    if (event.key !== "Escape" || !state.open) return;
    close();
  }

  function onPlayClick() {
    void play();
  }

  function onPauseClick() {
    pause();
  }

  function onResumeClick() {
    void resume();
  }

  function onStopClick() {
    stop();
  }

  function onLanguageChange() {
    const value = elements.language?.value || "";
    if (value) setLanguage(value);
  }

  function onVoiceChange() {
    const value = elements.voice?.value || "";
    const mode = currentMode();
    if (mode === "system") {
      setSystemVoice(value);
    } else if (value) {
      setVoice(value);
    }
  }

  function onEngineChange() {
    const value = elements.engine?.value || "";
    setEngine(value);
  }

  function onSpeedInput() {
    if (elements.speedOutput && elements.speed) {
      elements.speedOutput.textContent = formatSpeedLabel(elements.speed.value);
    }
  }

  function onSpeedChange() {
    if (elements.speed) setSpeed(elements.speed.value);
  }

  function onDownloadClick() {
    void downloadSelectedVoice();
  }

  function onClearCacheClick() {
    void removeSelectedVoiceFromCache();
  }

  function onVoicesChanged() {
    if (state.open) renderVoiceOptions();
  }

  root.hidden = true;
  toggleButton?.setAttribute("aria-expanded", "false");
  populateLanguageOptions();
  populateEngineOptions();
  if (elements.speed) {
    elements.speed.min = String(TTS_SPEED_MIN);
    elements.speed.max = String(TTS_SPEED_MAX);
    elements.speed.step = "0.1";
  }

  toggleButton?.addEventListener("click", onToggleClick);
  elements.close?.addEventListener("click", onCloseClick);
  elements.play?.addEventListener("click", onPlayClick);
  elements.pause?.addEventListener("click", onPauseClick);
  elements.resume?.addEventListener("click", onResumeClick);
  elements.stop?.addEventListener("click", onStopClick);
  elements.language?.addEventListener("change", onLanguageChange);
  elements.voice?.addEventListener("change", onVoiceChange);
  elements.engine?.addEventListener("change", onEngineChange);
  elements.speed?.addEventListener("input", onSpeedInput);
  elements.speed?.addEventListener("change", onSpeedChange);
  elements.download?.addEventListener("click", onDownloadClick);
  elements.clearCache?.addEventListener("click", onClearCacheClick);
  document.addEventListener("keydown", onDocumentKeyDown);
  document.addEventListener("kreader:page-sync", onPageSync);
  document.addEventListener("scroll", onDocumentScroll, true);
  unsubscribeVoices = systemSpeaker.addVoicesChangedListener?.(onVoicesChanged) || (() => {});

  const unsubscribeLocale = onLocaleChanged(() => {
    populateLanguageOptions();
    updateEngineOptionLabels();
    renderVoiceOptions();
    renderSource();
    renderVoiceMeta();
    renderEngineHint();
    renderProgress();
    renderStatus();
  });

  renderVoiceOptions();
  renderSource();
  renderStatus();

  return {
    open,
    close,
    toggle,
    play,
    speakText,
    speakSelection,
    speakTerm,
    pause,
    resume,
    stop,
    setLanguage,
    setVoice,
    setSystemVoice,
    setEngine,
    setSpeed,
    downloadSelectedVoice,
    removeSelectedVoiceFromCache,
    resetDocument,
    refreshSourcePreview,
    syncUi,
    getState: () => ({
      open: state.open,
      phase: state.phase,
      settings: { ...state.settings },
      activeEngine: state.activeEngine,
      effectiveEngine: currentMode(),
      source: state.source ? { ...state.source } : null,
      fragments: [...state.fragments],
      fragmentIndex: state.fragmentIndex,
      continuous: state.continuous,
      chunkPage: state.chunk?.page ?? null,
      chunkTotal: state.chunk?.total ?? null,
      status: state.status ? { ...state.status } : null,
      cache: { ...state.cache },
    }),
    destroy() {
      haltPlayback();
      sourcePreview.destroyPreview();
      unsubscribeLocale?.();
      unsubscribeVoices?.();
      toggleButton?.removeEventListener("click", onToggleClick);
      elements.close?.removeEventListener("click", onCloseClick);
      elements.play?.removeEventListener("click", onPlayClick);
      elements.pause?.removeEventListener("click", onPauseClick);
      elements.resume?.removeEventListener("click", onResumeClick);
      elements.stop?.removeEventListener("click", onStopClick);
      elements.language?.removeEventListener("change", onLanguageChange);
      elements.voice?.removeEventListener("change", onVoiceChange);
      elements.engine?.removeEventListener("change", onEngineChange);
      elements.speed?.removeEventListener("input", onSpeedInput);
      elements.speed?.removeEventListener("change", onSpeedChange);
      elements.download?.removeEventListener("click", onDownloadClick);
      elements.clearCache?.removeEventListener("click", onClearCacheClick);
      document.removeEventListener("keydown", onDocumentKeyDown);
      document.removeEventListener("kreader:page-sync", onPageSync);
      document.removeEventListener("scroll", onDocumentScroll, true);
      try {
        workerClient.terminate?.();
      } catch {
        // ignore
      }
      try {
        player.destroy?.();
      } catch {
        // ignore
      }
    },
  };
}
