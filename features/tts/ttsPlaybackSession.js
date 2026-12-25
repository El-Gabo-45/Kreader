/**
 * Sesión de reproducción TTS: preparación del motor (Piper o voz del
 * sistema), síntesis por fragmentos, pausa/reanudación, navegación continua
 * entre páginas/secciones y reproducción de texto o selección.
 */

import {
  TTS_ENGINE_PREFERENCES,
  clampTtsSpeed,
  formatSpeedLabel,
  saveTtsSettings,
  resolveTtsEngineMode,
  selectPiperVoice,
} from "./ttsModel.js";
import { isEpubRenderer } from "./ttsExtractor.js";
import {
  advanceRendererPage,
  createNarrationChunk,
  getNarrationPage,
  getNarrationTotalPages,
} from "./ttsNarration.js";
import { createPlainTextMap } from "./ttsTextMap.js";
import { formatCacheProgress, formatVoiceName } from "./ttsFormatters.js";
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
  function plainChunk(
    text,
    { label = t("tts.selection"), kind = "selection", page = null, total = 0 } = {},
  ) {
    return {
      text,
      textMap: createPlainTextMap(text),
      page,
      total,
      kind,
      label,
    };
  }

  function clearResumeGate() {
    const gate = state.resumeGate;
    state.resumeGate = null;
    gate?.resolve?.();
  }

  function waitForPauseGate(token) {
    if (state.phase !== "paused" || state.pausedWhilePlaying) return Promise.resolve();
    if (state.resumeGate?.token === token) return state.resumeGate.promise;
    let resolve;
    const promise = new Promise((done) => {
      resolve = done;
    });
    state.resumeGate = { token, promise, resolve };
    return promise;
  }

  function haltPlayback() {
    state.sessionToken += 1;
    clearResumeGate();
    clearNarrationHighlight();
    try {
      player.stop?.();
    } catch {
      // ignore
    }
    try {
      systemSpeaker.stop?.();
    } catch {
      // ignore
    }
    try {
      state.playbackAbort?.abort?.();
    } catch {
      // ignore
    }
    state.playbackAbort = null;
    state.pausedWhilePlaying = false;
    state.needsResynth = false;
    return state.sessionToken;
  }

  function failSession(token, message) {
    if (token !== state.sessionToken) return;
    haltPlayback();
    state.phase = "idle";
    state.fragments = [];
    state.fragmentIndex = 0;
    state.fragmentMatches = [];
    state.chunk = null;
    state.continuous = false;
    state.activeEngine = null;
    setStatus("error", message);
    syncUi();
  }

  async function ensurePiperReady(voice, { token, onProgress } = {}) {
    if (workerClient.getLoadedVoiceId?.() === voice.id) {
      state.activeEngine = "piper";
      return;
    }
    const signal = state.playbackAbort?.signal;
    const assets = await voiceCache.load(voice, {
      signal,
      onProgress: (progress) => {
        if (token !== state.sessionToken) return;
        onProgress?.(formatCacheProgress(voice, progress));
      },
    });
    if (token !== state.sessionToken) return;
    await workerClient.initializeVoice(voice, assets, {
      signal,
      onProgress: ({ stage, message } = {}) => {
        if (token !== state.sessionToken) return;
        if (message) onProgress?.(message);
        else if (stage === "runtime") onProgress?.(t("tts.loadingEngine"));
        else onProgress?.(t("tts.preparingVoiceNamed", { name: formatVoiceName(voice) }));
      },
    });
    if (token !== state.sessionToken) return;
    state.activeEngine = "piper";
  }

  async function loadNextChunk(token) {
    if (!state.continuous) return false;
    const renderer = getRenderer?.();
    if (!renderer || renderer.isLoaded?.() === false) return false;

    const currentPage = Number(state.chunk?.page) || getNarrationPage(renderer);
    const total = Number(state.chunk?.total) || getNarrationTotalPages(renderer);
    let nextPage = currentPage + 1;
    clearNarrationHighlight();

    // EPUB: la narración avanza por secciones completas (y el renderer
    // mantiene sincronizada la página global real que corresponde a cada una).
    if (isEpubRenderer(renderer) && typeof renderer.goToNextSection === "function") {
      for (;;) {
        if (token !== state.sessionToken) return false;
        const moved = await renderer.goToNextSection();
        if (token !== state.sessionToken) return false;
        if (!moved) return false;
        const page = getNarrationPage(renderer);
        const totalPages = getNarrationTotalPages(renderer);
        syncNarrationPosition(renderer, page, totalPages);
        const chunk = await createNarrationChunk(renderer);
        if (token !== state.sessionToken) return false;
        const fragments = splitChunkText(chunk?.text || "");
        if (fragments.length > 0) {
          applyChunkState(chunk, fragments);
          return true;
        }
      }
    }

    while (nextPage <= total) {
      if (token !== state.sessionToken) return false;
      await advanceRendererPage(renderer, nextPage);
      if (token !== state.sessionToken) return false;
      syncNarrationPosition(renderer, nextPage, total);
      const chunk = await createNarrationChunk(renderer, { page: nextPage });
      if (token !== state.sessionToken) return false;
      const fragments = splitChunkText(chunk?.text || "");
      if (fragments.length > 0) {
        applyChunkState(chunk, fragments);
        return true;
      }
      nextPage += 1;
    }
    return false;
  }

  async function runSession(token) {
    let audioRequests = new Map();
    let activeChunk = state.chunk;
    const requestAudio = (index) => {
      if (audioRequests.has(index)) return audioRequests.get(index);
      const promise = workerClient.synthesize({
        text: state.fragments[index],
        speed: state.settings.speed,
        speakerId: Number(currentVoice()?.defaultSpeaker) || 0,
      });
      audioRequests.set(index, promise);
      return promise;
    };

    while (token === state.sessionToken) {
      await waitForPauseGate(token);
      if (token !== state.sessionToken) return;

      if (state.chunk !== activeChunk) {
        activeChunk = state.chunk;
        audioRequests = new Map();
      }

      if (state.fragmentIndex >= state.fragments.length) {
        const advanced = await loadNextChunk(token);
        if (token !== state.sessionToken) return;
        if (!advanced) break;
        activeChunk = state.chunk;
        audioRequests = new Map();
        continue;
      }

      const index = state.fragmentIndex;
      const text = state.fragments[index];
      const total = state.fragments.length;

      if (state.activeEngine === "system") {
        showFragmentHighlight(index);
        if (state.phase !== "paused") {
          state.phase = "playing";
          syncUi();
        }
        const systemVoice = resolveSystemVoice();
        const result = await systemSpeaker.speak(text, {
          voice: systemVoice,
          language: currentLanguage(),
          speed: state.settings.speed,
        });
        if (token !== state.sessionToken) return;
        if (result === "stopped") return;
        if (result === "error") {
          failSession(token, t("tts.systemVoiceFailed"));
          return;
        }
      } else {
        if (state.phase !== "paused") {
          state.phase = "synthesizing";
          syncUi();
        }
        let audio;
        try {
          audio = await requestAudio(index);
        } catch (error) {
          if (token !== state.sessionToken) return;
          if (
            state.settings.engine === "auto" &&
            systemSpeaker.supported &&
            state.activeEngine === "piper"
          ) {
            state.localFailure = true;
            state.activeEngine = "system";
            setStatus("info", t("tts.piperFallback"));
            renderVoiceOptions();
            continue;
          }
          failSession(
            token,
            t("tts.synthesisFailed", {
              detail: error?.message || t("tts.unknownError"),
            }),
          );
          return;
        }
        if (token !== state.sessionToken) return;
        await waitForPauseGate(token);
        if (token !== state.sessionToken) return;

        if (!audio?.samples?.length) {
          state.fragmentIndex += 1;
          syncUi();
          continue;
        }
        if (index + 1 < total) {
          void requestAudio(index + 1).catch(() => {});
        }
        showFragmentHighlight(index);
        if (state.phase !== "paused") {
          state.phase = "playing";
          syncUi();
        }
        const result = await player.play(audio.samples, audio.sampleRate);
        if (token !== state.sessionToken) return;
        if (result === "stopped") return;
        if (result === "error") {
          failSession(token, t("tts.audioPlaybackFailed"));
          return;
        }
      }

      if (token !== state.sessionToken) return;
      state.fragmentIndex += 1;
      syncUi();
    }

    if (token === state.sessionToken) {
      clearNarrationHighlight();
      state.phase = "idle";
      state.fragments = [];
      state.fragmentIndex = 0;
      state.fragmentMatches = [];
      state.chunk = null;
      state.continuous = false;
      state.activeEngine = null;
      state.needsResynth = false;
      state.playbackAbort = null;
      setStatus("success", t("tts.finished"));
      syncUi();
    }
  }

  async function buildInitialChunk(renderer, options = {}) {
    if (!renderer || renderer.isLoaded?.() === false) return null;
    try {
      return await createNarrationChunk(renderer, options);
    } catch (error) {
      console.warn(t("tts.extractReadError"), error);
      return null;
    }
  }

  function launchSession(token) {
    runSession(token).catch((error) => {
      if (token !== state.sessionToken) return;
      failSession(
        token,
        t("tts.readingFailed", {
          detail: error?.message || t("tts.unknownError"),
        }),
      );
    });
  }

  async function prepareNarrationEngine(token) {
    const mode = currentMode();
    if (!mode) {
      failSession(token, t("tts.unsupported"));
      return false;
    }

    let engine = mode;
    let fallbackNotice = "";

    if (engine === "piper") {
      const voice = currentVoice();
      if (!voice) {
        failSession(token, t("tts.piperNoVoices"));
        return false;
      }
      try {
        await ensurePiperReady(voice, {
          token,
          onProgress: (message) => {
            if (token === state.sessionToken && message) setStatus("info", message);
          },
        });
        if (token !== state.sessionToken) return false;
      } catch (error) {
        if (token !== state.sessionToken || error?.name === "AbortError") return false;
        if (state.settings.engine === "auto" && systemSpeaker.supported) {
          engine = "system";
          state.localFailure = true;
          state.activeEngine = "system";
          fallbackNotice = t("tts.piperUnavailableFallback");
          renderVoiceOptions();
        } else {
          failSession(
            token,
            t("tts.piperPrepareFailed", {
              detail: error?.message || t("tts.unknownError"),
            }),
          );
          return false;
        }
      }
    }

    if (token !== state.sessionToken) return false;
    if (engine === "system" && !systemSpeaker.supported) {
      failSession(token, t("tts.systemVoiceUnavailable"));
      return false;
    }
    state.activeEngine = engine;
    state.phase = "synthesizing";
    if (fallbackNotice) setStatus("info", fallbackNotice);
    else setStatus(null);
    syncUi();
    return true;
  }

  async function startPreparedChunk(token, chunk, options = {}) {
    const {
      continuous = false,
      emptyMessage = t("tts.noReadableText"),
      statusText = null,
    } = options;
    const fragments = splitChunkText(chunk?.text || "");
    if (fragments.length === 0) {
      failSession(token, emptyMessage);
      return false;
    }

    state.chunk = chunk;
    state.continuous = Boolean(continuous);
    state.fragments = fragments;
    state.fragmentIndex = 0;
    state.fragmentMatches = indexFragmentMatches(chunk?.textMap, fragments);
    state.source = {
      text: chunk.text || "",
      label: chunk.label || "",
      kind: chunk.kind || "document",
    };
    renderSource();
    setStatus(statusText ? "info" : null, statusText || "");
    syncUi();

    const ready = await prepareNarrationEngine(token);
    if (!ready) return false;
    launchSession(token);
    return true;
  }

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
