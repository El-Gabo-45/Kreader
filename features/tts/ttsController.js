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
import { createSystemSpeaker } from "./ttsSystemSpeaker.js";
import { getSelectionRange, isSelectionVisibleForRenderer } from "./ttsVisibility.js";
import { saveActiveReadingProgress } from "../../shared/storage/readingProgress.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";

function systemVoiceValue(voice) {
  return String(voice?.voiceURI || voice?.name || "");
}

function formatQualityLabel(quality) {
  switch (quality) {
    case "Rápida (x_low)":
      return t("tts.qualityFastXLow");
    case "Rápida (low)":
      return t("tts.qualityFastLow");
    default:
      return quality === "Media" ? t("tts.qualityMedium") : String(quality || "");
  }
}

function formatLanguageLabel(voice) {
  const code = voice?.language || voice?.code || "";
  if (code === "es-ES") return t("tts.languageEsES");
  if (code === "es-MX") return t("tts.languageEsMX");
  return voice?.languageLabel || voice?.label || code || "";
}

function formatLicenseName(license) {
  const name = String(license?.name || "");
  return name === "Dominio público" ? t("tts.licensePublicDomain") : name;
}

function formatVoiceName(voice) {
  const name = String(voice?.name || t("tts.voiceName"));
  switch (name) {
    case "CarlFM (rápida)":
      return t("tts.voiceNameCarlfmFast");
    case "LibriTTS-R (904 voces)":
      return t("tts.voiceNameLibrittsVoices", { count: 904 });
    case "Google (multi-voz)":
      return t("tts.voiceNameGoogleMulti");
    case "MLS (multi-voz)":
      return t("tts.voiceNameMlsMulti");
    default:
      return name;
  }
}

function formatCacheProgress(voice, progress) {
  if (progress?.fromCache) return t("tts.loadingVoiceCache", { name: formatVoiceName(voice) });
  const kind = progress?.asset === "tokens" ? "tokens" : t("tts.modelAsset");
  if (progress?.percent != null) {
    return t("tts.downloadingVoiceProgress", {
      name: formatVoiceName(voice),
      kind,
      percent: progress.percent,
    });
  }
  if (progress?.loaded) {
    return t("tts.downloadingVoiceSize", {
      name: formatVoiceName(voice),
      size: formatBytes(progress.loaded),
    });
  }
  return t("tts.downloadingVoiceSimple", { name: formatVoiceName(voice) });
}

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

  let sourceSeq = 0;
  let unsubscribeVoices = () => {};

  function persistSettings() {
    saveTtsSettings(state.settings, settingsStorage);
  }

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

  function setStatus(type, text) {
    state.status = text ? { type: type || "info", text: String(text) } : null;
    renderStatus();
  }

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
    const voice = currentVoice();
    node.removeAttribute("title");
    if (mode === "system") {
      const chosen = resolveSystemVoice();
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
    const voice = currentVoice();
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

  function splitChunkText(text) {
    return splitText(text)
      .map((fragment) => String(fragment || "").trim())
      .filter(Boolean);
  }

  function indexFragmentMatches(textMap, fragments) {
    if (!textMap?.positions?.length) return fragments.map(() => null);
    let cursor = 0;
    return fragments.map((fragment) => {
      const match = findFragmentRange(textMap, fragment, cursor);
      if (match) cursor = match.end;
      return match;
    });
  }

  function applyChunkState(chunk, fragments = null) {
    const list = fragments || splitChunkText(chunk?.text || "");
    state.chunk = chunk || null;
    state.fragments = list;
    state.fragmentIndex = 0;
    state.fragmentMatches = indexFragmentMatches(chunk?.textMap, list);
    state.source = chunk?.text
      ? {
          text: chunk.text,
          label: chunk.label || "",
          kind: chunk.kind || "document",
        }
      : null;
    renderSource();
  }

  function clearNarrationHighlight() {
    try {
      highlighter.clear?.();
    } catch {
      // El resaltado es auxiliar y no debe interrumpir la lectura.
    }
  }

  function showFragmentHighlight(index) {
    const match = state.fragmentMatches?.[index];
    const map = state.chunk?.textMap;
    if (!match || !map?.positions?.length) {
      clearNarrationHighlight();
      return;
    }
    const ranges = createDomRangesForSpan(map, match.start, match.end);
    if (ranges.length === 0) {
      clearNarrationHighlight();
      return;
    }
    try {
      highlighter.show?.(ranges);
    } catch {
      clearNarrationHighlight();
    }
  }

  function syncNarrationPosition(renderer, page, total) {
    const safePage = Math.max(1, Math.round(Number(page) || 1));
    const safeTotal = Math.max(safePage, Math.round(Number(total) || safePage));
    try {
      const docType = isEpubRenderer(renderer) ? "epub" : "pdf";
      saveActiveReadingProgress(docType, { page: safePage });
    } catch {
      // Sin almacenamiento disponible: la lectura continúa igualmente.
    }
    try {
      document.dispatchEvent(
        new CustomEvent("kreader:page-sync", {
          detail: { page: safePage, total: safeTotal },
        }),
      );
    } catch {
      // Entornos sin CustomEvent (pruebas mínimas).
    }
  }

  function getSelectionRangeFromScope(scope) {
    try {
      const selection = scope?.getSelection?.() || scope?.defaultView?.getSelection?.() || null;
      return getSelectionRange(selection);
    } catch {
      return null;
    }
  }

  function getActiveSelectionRange(renderer) {
    if (isEpubRenderer(renderer)) {
      const contents = renderer?.getView?.()?.renderer?.getContents?.() || [];
      for (const content of contents) {
        const range = getSelectionRangeFromScope(content?.doc);
        if (!range) continue;
        if (!isSelectionVisibleForRenderer(renderer, range)) continue;
        return range;
      }
    }
    const range = getSelectionRangeFromScope(globalThis);
    if (!range) return null;
    if (!isSelectionVisibleForRenderer(renderer, range)) return null;
    return range;
  }

  function getRangeText(range) {
    try {
      return String(range?.toString?.() || "").trim();
    } catch {
      return "";
    }
  }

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

    const voice = currentVoice();
    const language = voice?.language || TTS_LANGUAGES[0]?.code || "es-ES";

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

  async function refreshSourcePreview() {
    const seq = ++sourceSeq;
    const renderer = getRenderer?.();
    if (!renderer || renderer.isLoaded?.() === false) {
      state.source = null;
      renderSource();
      return null;
    }
    try {
      const source = await captureTtsSource(renderer);
      if (seq !== sourceSeq) return source;
      if (state.phase === "idle") {
        state.source = source;
        renderSource();
      }
      return source;
    } catch (error) {
      if (seq !== sourceSeq) return null;
      console.warn(t("tts.extractError"), error);
      if (state.phase === "idle") {
        state.source = null;
        renderSource();
      }
      return null;
    }
  }

  let previewRefreshTimer = null;

  function schedulePreviewRefresh() {
    if (!state.open || state.phase !== "idle") return;
    if (previewRefreshTimer != null) clearTimeout(previewRefreshTimer);
    previewRefreshTimer = setTimeout(() => {
      previewRefreshTimer = null;
      if (state.open && state.phase === "idle") void refreshSourcePreview();
    }, 120);
  }

  function onPageSync() {
    schedulePreviewRefresh();
  }

  function onDocumentScroll() {
    schedulePreviewRefresh();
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

  function resetDocument() {
    stop({ silent: true });
    sourceSeq += 1;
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
      sourceSeq += 1;
      if (previewRefreshTimer != null) {
        clearTimeout(previewRefreshTimer);
        previewRefreshTimer = null;
      }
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
