/**
 * Sesión de reproducción TTS: preparación del motor (Piper o voz del
 * sistema), síntesis por fragmentos, pausa/reanudación, navegación continua
 * entre páginas/secciones y reproducción de texto o selección.
 */

import { createTtsPlaybackCore } from "./ttsPlaybackCore.js";
import { getNarrationPage } from "./ttsNarration.js";
import { t } from "../../shared/i18n/index.js";

export function createTtsPlaybackSession({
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
  persistSettings,
}) {
  const core = createTtsPlaybackCore({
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
    persistSettings,
  });
  const {
    plainChunk,
    clearResumeGate,
    waitForPauseGate,
    haltPlayback,
    failSession,
    ensurePiperReady,
    loadNextChunk,
    runSession,
    buildInitialChunk,
    launchSession,
    prepareNarrationEngine,
    startPreparedChunk,
  } = core;

  async function speakText(text, options = {}) {
    const normalized = String(text ?? "").trim();
    if (!normalized) return false;
    const continuous = options.continuous === true;
    let renderer = null;
    let startRange = null;
    try {
      renderer = getRenderer?.() ?? null;
      startRange = continuous ? options.startRange || getActiveSelectionRange(renderer) : null;
    } catch (error) {
      console.warn(t("tts.extractReadError"), error);
      renderer = null;
      startRange = null;
    }

    if (state.phase !== "idle") stop({ silent: true });

    try {
      void player.unlock?.();
    } catch {
      // La reproducción intentará reanudar el contexto más adelante.
    }

    const token = ++state.sessionToken;
    clearResumeGate();
    try {
      state.playbackAbort?.abort?.();
    } catch {
      // ignore
    }
    state.playbackAbort = typeof AbortController === "function" ? new AbortController() : null;
    state.phase = "loading";
    state.activeEngine = null;
    state.fragments = [];
    state.fragmentIndex = 0;
    state.fragmentMatches = [];
    state.chunk = null;
    state.continuous = continuous;
    state.pausedWhilePlaying = false;
    state.needsResynth = false;
    syncUi();

    let chunk = null;
    if (continuous) {
      chunk = await buildInitialChunk(renderer, {
        startRange,
        selectionText: normalized,
      });
      if (token !== state.sessionToken) return false;
    }
    if (!chunk || !String(chunk.text || "").trim()) {
      chunk = plainChunk(normalized, {
        label: options.label || t("tts.selection"),
        kind: options.kind || "selection",
        page: chunk?.page ?? getNarrationPage(renderer),
        total: chunk?.total ?? 0,
      });
    }

    const label = chunk.label || options.label || "";
    const statusText =
      options.statusText ||
      (label ? t("tts.preparingLabel", { label: label.toLowerCase() }) : t("tts.preparingReading"));
    return startPreparedChunk(token, chunk, {
      continuous,
      emptyMessage: options.emptyMessage || t("tts.noReadableText"),
      statusText,
    });
  }

  function speakSelection(text) {
    return speakText(text, {
      continuous: true,
      label: t("tts.selection"),
      kind: "selection",
      statusText: t("tts.preparingSelection"),
    });
  }

  function speakTerm(text) {
    return speakText(text, {
      continuous: false,
      label: t("tts.lookedUpTerm"),
      kind: "selection",
      statusText: t("tts.preparingTerm"),
    });
  }

  async function play() {
    if (state.phase === "paused") {
      await resume();
      return true;
    }
    if (state.phase !== "idle") return false;

    let renderer = null;
    let startRange = null;
    let selectionText = "";
    try {
      renderer = getRenderer?.() ?? null;
      startRange = renderer ? getActiveSelectionRange(renderer) : null;
      selectionText = getRangeText(startRange);
    } catch (error) {
      console.warn(t("tts.extractReadError"), error);
      renderer = null;
      startRange = null;
      selectionText = "";
    }

    try {
      void player.unlock?.();
    } catch {
      // La reproducción intentará reanudar el contexto más adelante.
    }

    const token = ++state.sessionToken;
    clearResumeGate();
    try {
      state.playbackAbort?.abort?.();
    } catch {
      // ignore
    }
    state.playbackAbort = typeof AbortController === "function" ? new AbortController() : null;
    state.phase = "loading";
    state.activeEngine = null;
    state.fragments = [];
    state.fragmentIndex = 0;
    state.fragmentMatches = [];
    state.chunk = null;
    state.continuous = true;
    state.pausedWhilePlaying = false;
    state.needsResynth = false;
    syncUi();

    const chunk = await buildInitialChunk(renderer, {
      startRange,
      selectionText,
    });
    if (token !== state.sessionToken) return false;
    if (!chunk || !String(chunk.text || "").trim()) {
      failSession(token, t("tts.noReadableSelectionOrPage"));
      return false;
    }

    const statusText = chunk.label
      ? t("tts.preparingLabel", { label: chunk.label.toLowerCase() })
      : t("tts.preparingReading");
    return startPreparedChunk(token, chunk, {
      continuous: true,
      emptyMessage: t("tts.noReadableSelectionOrPage"),
      statusText,
    });
  }

  function pause() {
    if (state.phase === "playing") {
      if (state.activeEngine === "system") systemSpeaker.pause?.();
      else player.pause?.();
      state.pausedWhilePlaying = true;
      state.phase = "paused";
      setStatus("info", t("tts.paused"));
      syncUi();
      return true;
    }
    if (state.phase === "synthesizing") {
      state.pausedWhilePlaying = false;
      state.phase = "paused";
      setStatus("info", t("tts.paused"));
      syncUi();
      return true;
    }
    return false;
  }

  async function resume() {
    if (state.phase !== "paused") return false;
    if (state.needsResynth) {
      setStatus(null);
      state.needsResynth = false;
      state.pausedWhilePlaying = false;
      state.phase = "synthesizing";
      const token = state.sessionToken;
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
      return true;
    }

    const token = state.sessionToken;
    const wasPlaying = state.pausedWhilePlaying;
    state.pausedWhilePlaying = false;
    setStatus(null);

    if (wasPlaying) {
      if (state.activeEngine === "system") systemSpeaker.resume?.();
      else await player.resume?.();
      if (token !== state.sessionToken || state.phase !== "paused") return false;
      state.phase = "playing";
    } else {
      const gate = state.resumeGate;
      state.resumeGate = null;
      state.phase = "synthesizing";
      gate?.resolve?.();
    }
    syncUi();
    return true;
  }

  function stop({ silent = false } = {}) {
    const wasActive = state.phase !== "idle" || state.fragments.length > 0;
    haltPlayback();
    state.phase = "idle";
    state.fragments = [];
    state.fragmentIndex = 0;
    state.fragmentMatches = [];
    state.chunk = null;
    state.continuous = false;
    state.activeEngine = null;
    if (silent) {
      setStatus(null);
    } else if (wasActive) {
      setStatus("info", t("tts.stopped"));
    }
    syncUi();
    return wasActive;
  }

  return {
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
  };
}
