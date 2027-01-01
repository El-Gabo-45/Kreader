/**
 * Núcleo de reproducción TTS: fragmentos, motor Piper/sistema, síntesis,
 * avance continuo entre páginas/secciones y control de sesión.
 */

import { isEpubRenderer } from "./ttsExtractor.js";
import { detectTtsLanguage } from "./ttsLanguage.js";
import {
  advanceRendererPage,
  createNarrationChunk,
  getNarrationPage,
  getNarrationTotalPages,
} from "./ttsNarration.js";
import { createPlainTextMap } from "./ttsTextMap.js";
import { formatCacheProgress, formatVoiceName } from "./ttsFormatters.js";
import { t } from "../../shared/i18n/index.js";

export function createTtsPlaybackCore({
  state,
  player,
  systemSpeaker,
  workerClient,
  voiceCache,
  getRenderer,
  voiceForLanguage,
  currentLanguage,
  resolveSystemSpeech,
  resolveSystemVoice,
  currentMode,
  splitChunkText,
  indexFragmentMatches,
  applyChunkState,
  clearNarrationHighlight,
  showFragmentHighlight,
  syncNarrationPosition,
  setStatus,
  syncUi,
  renderSource,
  renderVoiceOptions,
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
    state.chunkLanguage = null;
    setStatus("error", message);
    renderVoiceOptions?.();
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

  function detectLanguage(text, fallback = "") {
    return detectTtsLanguage(text, {
      fallback: fallback || state.chunkLanguage || state.language || currentLanguage(),
    });
  }

  function applyActiveLanguage(language) {
    const next = language || "";
    if (state.language === next) return;
    state.language = next;
    renderVoiceOptions?.();
  }

  async function runSession(token) {
    let audioRequests = new Map();
    let activeChunk = state.chunk;
    const requestAudio = (index, voice) => {
      if (audioRequests.has(index)) return audioRequests.get(index);
      const promise = workerClient.synthesize({
        text: state.fragments[index],
        speed: state.settings.speed,
        speakerId: Number(voice?.defaultSpeaker) || 0,
      });
      audioRequests.set(index, promise);
      return promise;
    };

    while (token === state.sessionToken) {
      await waitForPauseGate(token);
      if (token !== state.sessionToken) return;

      if (state.chunk !== activeChunk) {
        activeChunk = state.chunk;
        state.chunkLanguage = detectLanguage(state.chunk?.text || "", currentLanguage());
        applyActiveLanguage(state.chunkLanguage);
        audioRequests = new Map();
      }

      if (state.fragmentIndex >= state.fragments.length) {
        const advanced = await loadNextChunk(token);
        if (token !== state.sessionToken) return;
        if (!advanced) break;
        activeChunk = state.chunk;
        state.chunkLanguage = detectLanguage(state.chunk?.text || "", currentLanguage());
        applyActiveLanguage(state.chunkLanguage);
        audioRequests = new Map();
        continue;
      }

      const index = state.fragmentIndex;
      const text = state.fragments[index];
      const total = state.fragments.length;
      const language = detectLanguage(text);
      applyActiveLanguage(language);
      const voice = voiceForLanguage(language);

      if (state.activeEngine === "system") {
        showFragmentHighlight(index);
        if (state.phase !== "paused") {
          state.phase = "playing";
          syncUi();
        }
        const speechPlan =
          typeof resolveSystemSpeech === "function"
            ? resolveSystemSpeech(language)
            : {
                voice: resolveSystemVoice(language),
                language,
              };
        let result = await systemSpeaker.speak(text, {
          voice: speechPlan.voice,
          language: speechPlan.language,
          speed: state.settings.speed,
        });
        if (token !== state.sessionToken) return;
        if (result === "error" && speechPlan.language !== currentLanguage()) {
          // Algunos motores rechazan una voz/idioma aunque exista en la lista:
          // reintenta una vez con la voz manual configurada por el usuario.
          const fallbackPlan = resolveSystemSpeech(currentLanguage());
          result = await systemSpeaker.speak(text, {
            voice: fallbackPlan.voice,
            language: fallbackPlan.language,
            speed: state.settings.speed,
          });
          if (token !== state.sessionToken) return;
        }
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
          if (voice && workerClient.getLoadedVoiceId?.() !== voice.id) {
            await ensurePiperReady(voice, {
              token,
              onProgress: (message) => {
                if (token === state.sessionToken && message) setStatus("info", message);
              },
            });
            if (token !== state.sessionToken) return;
          }
          audio = await requestAudio(index, voice);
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
          const nextText = state.fragments[index + 1];
          const nextLanguage = detectLanguage(nextText, language);
          const nextVoice = voiceForLanguage(nextLanguage);
          if (nextVoice?.id === voice?.id) {
            void requestAudio(index + 1, nextVoice).catch(() => {});
          }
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
      state.chunkLanguage = null;
      setStatus("success", t("tts.finished"));
      renderVoiceOptions?.();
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
      const language = state.language || state.chunkLanguage || currentLanguage();
      const voice = voiceForLanguage(language);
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
    state.chunkLanguage = detectLanguage(chunk?.text || "", currentLanguage());
    applyActiveLanguage(state.chunkLanguage);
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

  return {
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
  };
}
