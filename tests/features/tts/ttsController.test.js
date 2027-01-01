import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTtsController } from "../../../features/tts/ttsController.js";
import { TTS_SETTINGS_KEY } from "../../../features/tts/ttsModel.js";
import { splitTtsText } from "../../../features/tts/ttsText.js";
import { applyLocale, resetLocaleForTests } from "../../../shared/i18n/index.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);

const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function mountTtsDom() {
  const parsed = new DOMParser().parseFromString(INDEX_HTML, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  return {
    root: document.getElementById("tts-panel"),
    toggle: document.querySelector(".toolbar__button--tts"),
    close: document.getElementById("tts-close"),
    status: document.getElementById("tts-status"),
    progressWrap: document.getElementById("tts-progress-wrap"),
    progress: document.getElementById("tts-progress"),
    progressLabel: document.getElementById("tts-progress-label"),
    currentFragment: document.getElementById("tts-current-fragment"),
    play: document.getElementById("tts-play-btn"),
    pause: document.getElementById("tts-pause-btn"),
    resume: document.getElementById("tts-resume-btn"),
    stop: document.getElementById("tts-stop-btn"),
    language: document.getElementById("tts-language-select"),
    voice: document.getElementById("tts-voice-select"),
    engine: document.getElementById("tts-engine-select"),
    speed: document.getElementById("tts-speed-input"),
    speedOutput: document.getElementById("tts-speed-output"),
    voiceMeta: document.getElementById("tts-voice-meta"),
    engineHint: document.getElementById("tts-engine-hint"),
    download: document.getElementById("tts-download-btn"),
    clearCache: document.getElementById("tts-clear-cache-btn"),
    sourceLabel: document.getElementById("tts-source-label"),
    preview: document.getElementById("tts-preview"),
  };
}

function makeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    dump: () => Object.fromEntries(store),
  };
}

function makePdfRenderer(text = "Hola mundo.") {
  return {
    type: "pdf",
    isLoaded: () => true,
    getCurrentPage: () => 1,
    getPdfDoc: () => ({
      numPages: 1,
      getPage: async () => ({
        getTextContent: async () => ({ items: [{ str: text }] }),
      }),
    }),
  };
}

function makePagedDomRenderer(pageTexts) {
  let currentPage = 1;
  const totalPages = pageTexts.length;
  const renderer = {
    type: "pdf",
    totalPages,
    isLoaded: () => true,
    getCurrentPage: () => currentPage,
    getPdfDoc: () => ({
      numPages: totalPages,
      getPage: async (pageNumber) => ({
        getTextContent: async () => ({
          items: (pageTexts[pageNumber - 1] || []).map((str) => ({ str, hasEOL: true })),
        }),
      }),
    }),
    renderPage: vi.fn(async (page) => {
      await Promise.resolve();
      renderer.paint(page);
      return true;
    }),
    paint(page) {
      currentPage = page;
      const layer = document.getElementById("text-layer");
      if (!layer) return;
      layer.dataset.pageNumber = String(page);
      layer.replaceChildren();
      for (const text of pageTexts[page - 1] || []) {
        const span = document.createElement("span");
        span.textContent = text;
        layer.appendChild(span);
      }
    },
  };
  return renderer;
}

const SYSTEM_VOICES = [
  { name: "Español", lang: "es-ES", voiceURI: "es" },
  { name: "México", lang: "es-MX", voiceURI: "mx" },
  { name: "English", lang: "en-US", voiceURI: "en" },
];

function makeVoiceCache({ initialCached = false, loadImpl, deleteImpl } = {}) {
  const cached = new Set(initialCached ? ["es-ES-davefx-medium"] : []);
  let loadHandler = loadImpl;
  return {
    has: vi.fn(async (voice) => cached.has(voice.id)),
    load: vi.fn((voice, options) => {
      if (loadHandler) return loadHandler(voice, options);
      options?.onProgress?.({
        voiceId: voice.id,
        asset: "model",
        loaded: 5,
        total: 10,
        percent: 50,
        fromCache: false,
      });
      options?.onProgress?.({
        voiceId: voice.id,
        asset: "tokens",
        loaded: 10,
        total: 10,
        percent: 100,
        fromCache: false,
      });
      cached.add(voice.id);
      return Promise.resolve({ model: new ArrayBuffer(4), tokens: new ArrayBuffer(2) });
    }),
    delete: vi.fn(async (voice) => {
      const result = deleteImpl ? await deleteImpl(voice) : true;
      cached.delete(voice.id);
      return result;
    }),
    cached,
    setLoadHandler: (handler) => {
      loadHandler = handler;
    },
  };
}

function makeWorkerClient({ initImpl, synthesizeImpl, loadedId = null } = {}) {
  let loadedVoiceId = loadedId;
  return {
    getLoadedVoiceId: vi.fn(() => loadedVoiceId),
    getReadyInfo: vi.fn(() => null),
    initializeVoice: vi.fn(async (voice, assets, options) => {
      if (initImpl) return initImpl(voice, assets, options);
      loadedVoiceId = voice.id;
      return {
        voiceId: voice.id,
        sampleRate: 22050,
        numSpeakers: 1,
        lang: "es",
      };
    }),
    synthesize: vi.fn(
      synthesizeImpl ||
        (async () => ({ samples: new Float32Array([0.1, 0.2]), sampleRate: 22050 })),
    ),
    terminate: vi.fn(),
  };
}

function makeSystemSpeaker({ supported = true, speakImpl, voices = SYSTEM_VOICES } = {}) {
  let currentVoices = voices.slice();
  const listeners = new Set();
  const unsubscribes = [];
  const speaker = {
    supported,
    getVoices: vi.fn(() => currentVoices),
    speak: vi.fn(speakImpl || (async () => "ended")),
    pause: vi.fn(() => true),
    resume: vi.fn(() => true),
    stop: vi.fn(() => false),
    addVoicesChangedListener: vi.fn((listener) => {
      listeners.add(listener);
      const off = vi.fn(() => listeners.delete(listener));
      unsubscribes.push(off);
      return off;
    }),
    emitVoices() {
      for (const listener of listeners) listener();
    },
    setVoices(next) {
      currentVoices = next.slice();
    },
    listeners,
    unsubscribes,
  };
  return speaker;
}

function makePlayer({ autoEnd = false } = {}) {
  let pending = null;
  const player = {
    unlock: vi.fn(async () => true),
    play: vi.fn((samples, sampleRate) => {
      if (autoEnd) return Promise.resolve("ended");
      return new Promise((resolve) => {
        pending = { resolve, samples, sampleRate };
      });
    }),
    pause: vi.fn(() => true),
    resume: vi.fn(async () => true),
    stop: vi.fn(() => {
      const current = pending;
      pending = null;
      current?.resolve("stopped");
      return Boolean(current);
    }),
    destroy: vi.fn(),
    finish(result = "ended") {
      const current = pending;
      pending = null;
      current?.resolve(result);
    },
    getPending: () => pending,
  };
  return player;
}

function deferredSynthesize() {
  const entries = [];
  return {
    entries,
    synthesize: vi.fn(
      (request) =>
        new Promise((resolve, reject) => {
          entries.push({ request, resolve, reject, done: false });
        }),
    ),
    resolveText(text, audio = { samples: new Float32Array([0.2, 0.4]), sampleRate: 22050 }) {
      const entry = entries.find((item) => item.request.text === text && !item.done);
      if (!entry) throw new Error(`No hay síntesis pendiente para ${text}`);
      entry.done = true;
      entry.resolve(audio);
      return entry.request;
    },
    rejectText(text, error = new Error("fallo")) {
      const entry = entries.find((item) => item.request.text === text && !item.done);
      if (!entry) throw new Error(`No hay síntesis pendiente para ${text}`);
      entry.done = true;
      entry.reject(error);
      return entry.request;
    },
  };
}

function setup(options = {}) {
  const dom = mountTtsDom();
  const storage = makeStorage(options.initialStorage);
  const voiceCache = options.voiceCache || makeVoiceCache();
  const workerClient = options.workerClient || makeWorkerClient();
  const player = options.player || makePlayer();
  const systemSpeaker = options.systemSpeaker || makeSystemSpeaker();
  const detectSupport = vi.fn(options.detectSupport || (() => true));
  const renderer = options.renderer === undefined ? makePdfRenderer() : options.renderer;
  const getRenderer = vi.fn(() =>
    "currentRenderer" in options ? options.currentRenderer : renderer,
  );
  const controller = createTtsController({
    root: dom.root,
    toggleButton: dom.toggle,
    settingsStorage: storage,
    voiceCache,
    workerClient,
    player,
    systemSpeaker,
    detectSupport,
    getRenderer,
    splitText: options.splitText,
    highlighter: options.highlighter,
  });
  return {
    dom,
    storage,
    voiceCache,
    workerClient,
    player,
    systemSpeaker,
    detectSupport,
    getRenderer,
    controller,
  };
}

function readSettings(storage) {
  const raw = storage.getItem(TTS_SETTINGS_KEY);
  return raw ? JSON.parse(raw) : null;
}

describe("ttsController", () => {
  let ctx;

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    ctx?.controller?.destroy();
    ctx = null;
    resetLocaleForTests();
    document.body.innerHTML = "";
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("abre y cierra el panel y muestra la vista previa del documento actual", async () => {
    ctx = setup({ renderer: makePdfRenderer("Hola mundo desde el PDF.") });
    const { dom, controller } = ctx;
    expect(dom.root.hidden).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("false");

    dom.toggle.click();
    await flush();
    expect(controller.getState().open).toBe(true);
    expect(dom.root.hidden).toBe(false);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");
    expect(dom.toggle.classList.contains("toolbar__button--active")).toBe(true);
    expect(dom.language.value).toBe("es-ES");
    expect(dom.language.options.length).toBeGreaterThan(10);
    expect(dom.engine.options).toHaveLength(3);
    expect(dom.engine.value).toBe("auto");
    expect(dom.voice.value).toBe("es-ES-davefx-medium");
    expect(Array.from(dom.voice.options).map((option) => option.value)).toEqual([
      "es-ES-davefx-medium",
      "es-ES-carlfm-x-low",
    ]);
    expect(dom.voiceMeta.textContent).toContain("Español (España)");
    expect(dom.voiceMeta.textContent).toContain("CC0 1.0");
    expect(dom.engineHint.textContent).toContain("Piper + sherpa-onnx");
    expect(dom.download.hidden).toBe(false);
    expect(dom.clearCache.hidden).toBe(true);
    expect(dom.sourceLabel.textContent).toBe("Página 1 de 1");
    expect(dom.play.disabled).toBe(false);
    expect(dom.pause.disabled).toBe(true);
    expect(dom.resume.disabled).toBe(true);
    expect(dom.stop.disabled).toBe(true);
    expect(dom.progressWrap.hidden).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dom.root.hidden).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("false");
    expect(dom.toggle.classList.contains("toolbar__button--active")).toBe(false);

    dom.toggle.click();
    await flush();
    expect(dom.root.hidden).toBe(false);
    dom.close.click();
    expect(dom.root.hidden).toBe(true);
  });

  it("muestra etiquetas de idioma TTS no vacías y las actualiza al cambiar el locale", async () => {
    ctx = setup();
    const { dom } = ctx;
    dom.toggle.click();
    await flush();

    const initialOptions = Array.from(dom.language.options);
    expect(initialOptions.length).toBeGreaterThan(10);
    expect(initialOptions.every((option) => option.textContent.trim().length > 0)).toBe(true);
    expect(dom.language.querySelector('option[value="es-ES"]').textContent).toBe(
      "Español (España)",
    );
    expect(dom.language.querySelector('option[value="es-MX"]').textContent).toBe(
      "Español (México)",
    );

    applyLocale("en", { persist: false });

    expect(dom.language.querySelector('option[value="es-ES"]').textContent).toBe("Spanish (Spain)");
    expect(dom.language.querySelector('option[value="es-MX"]').textContent).toBe(
      "Spanish (Mexico)",
    );
    expect(
      Array.from(dom.language.options).every((option) => option.textContent.trim().length > 0),
    ).toBe(true);
  });

  it("cambia idioma, voz, motor, voz del sistema y velocidad persistidos", async () => {
    ctx = setup();
    const { dom, controller, storage, systemSpeaker } = ctx;
    dom.toggle.click();
    await flush();

    dom.language.value = "en-US";
    dom.language.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(controller.getState().settings.voiceId).toBe("en-US-libritts-r-medium");
    expect(dom.voice.options).toHaveLength(1);
    expect(dom.voice.value).toBe("en-US-libritts-r-medium");
    expect(dom.voiceMeta.textContent).toContain("CC BY 4.0");
    expect(readSettings(storage).voiceId).toBe("en-US-libritts-r-medium");

    dom.language.value = "es-ES";
    dom.language.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    dom.voice.value = "es-ES-carlfm-x-low";
    dom.voice.dispatchEvent(new Event("change", { bubbles: true }));
    expect(controller.getState().settings.voiceId).toBe("es-ES-carlfm-x-low");
    expect(readSettings(storage).voiceId).toBe("es-ES-carlfm-x-low");
    expect(dom.speed.value).toBe("1");

    dom.engine.value = "system";
    dom.engine.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(controller.getState().settings.engine).toBe("system");
    expect(controller.getState().effectiveEngine).toBe("system");
    expect(dom.engineHint.textContent).toContain("SpeechSynthesis");
    expect(dom.download.hidden).toBe(true);
    expect(dom.clearCache.hidden).toBe(true);
    expect(Array.from(dom.voice.options).map((option) => option.value)).toEqual(["es"]);
    expect(dom.voice.value).toBe("es");
    expect(dom.voiceMeta.textContent).toContain("Voz del sistema: Español (es-ES)");

    dom.voice.dispatchEvent(new Event("change", { bubbles: true }));
    expect(readSettings(storage).systemVoiceURI).toBe("es");

    systemSpeaker.setVoices([{ name: "Nueva", lang: "es-ES", voiceURI: "nueva" }]);
    systemSpeaker.emitVoices();
    expect(dom.voice.value).toBe("nueva");

    dom.engine.value = "piper";
    dom.engine.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(dom.download.hidden).toBe(false);
    expect(dom.voiceMeta.textContent).toContain("Rápida");

    dom.speed.value = "1.8";
    dom.speed.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.speedOutput.textContent).toBe("1.8×");
    dom.speed.dispatchEvent(new Event("change", { bubbles: true }));
    expect(controller.getState().settings.speed).toBe(1.8);
    expect(readSettings(storage).speed).toBe(1.8);
    expect(controller.setSpeed(9)).toBe(2);
    expect(dom.speed.value).toBe("2");
    expect(dom.speedOutput.textContent).toBe("2.0×");
    expect(controller.setSpeed("no-numero")).toBe(1);

    expect(controller.setLanguage("xx-XX")).toBe(false);
    expect(controller.setVoice("no-existe")).toBe(false);
    expect(controller.setEngine("raro")).toBe(false);
  });

  it("reproduce con Piper en cola, precarga la siguiente frase y controla pausa, reanudación y parada", async () => {
    const synth = deferredSynthesize();
    const player = makePlayer();
    const splitText = vi.fn(() => ["Primera frase.", "Segunda frase.", "Tercera frase."]);
    ctx = setup({
      workerClient: makeWorkerClient({ synthesizeImpl: synth.synthesize }),
      player,
      splitText,
    });
    const { dom, controller, workerClient, voiceCache } = ctx;
    dom.toggle.click();
    await flush();

    const started = await controller.play();
    expect(started).toBe(true);
    await flush();
    expect(controller.getState().phase).toBe("synthesizing");
    expect(workerClient.initializeVoice).toHaveBeenCalledTimes(1);
    expect(voiceCache.load).toHaveBeenCalled();
    expect(synth.synthesize).toHaveBeenCalledTimes(1);
    expect(synth.entries[0].request).toMatchObject({
      text: "Primera frase.",
      speed: 1,
      speakerId: 0,
    });

    synth.resolveText("Primera frase.", {
      samples: new Float32Array([0.3, 0.4]),
      sampleRate: 16000,
    });
    await flush();
    expect(synth.synthesize).toHaveBeenCalledTimes(2);
    expect(synth.entries[1].request.text).toBe("Segunda frase.");
    expect(player.play).toHaveBeenCalledWith(expect.any(Float32Array), 16000);
    expect(Array.from(player.play.mock.calls[0][0])).toEqual(
      Array.from(new Float32Array([0.3, 0.4])),
    );
    expect(controller.getState().phase).toBe("playing");
    expect(dom.progress.max).toBe(3);
    expect(dom.progress.value).toBe(0);
    expect(dom.progressLabel.textContent).toBe("Leyendo frase 1 de 3");
    expect(dom.currentFragment.hidden).toBe(false);
    expect(dom.currentFragment.textContent).toBe("«Primera frase.»");
    expect(dom.play.disabled).toBe(true);
    expect(dom.pause.disabled).toBe(false);
    expect(dom.resume.disabled).toBe(true);
    expect(dom.stop.disabled).toBe(false);

    expect(controller.pause()).toBe(true);
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("paused");
    expect(dom.status.dataset.state).toBe("info");
    expect(dom.status.textContent).toBe("Lectura en pausa.");
    expect(dom.pause.disabled).toBe(true);
    expect(dom.resume.disabled).toBe(false);
    expect(dom.play.disabled).toBe(false);

    expect(await controller.resume()).toBe(true);
    expect(player.resume).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("playing");
    expect(dom.status.hidden).toBe(true);

    player.finish("ended");
    await flush();
    expect(controller.getState().fragmentIndex).toBe(1);
    expect(dom.progress.value).toBe(1);
    expect(dom.progressLabel.textContent).toBe("Sintetizando frase 2 de 3…");
    synth.resolveText("Segunda frase.", { samples: new Float32Array([0.5]), sampleRate: 22050 });
    await flush();
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(controller.getState().phase).toBe("playing");
    expect(dom.progressLabel.textContent).toBe("Leyendo frase 2 de 3");
    expect(dom.currentFragment.textContent).toBe("«Segunda frase.»");

    expect(controller.stop()).toBe(true);
    await flush();
    expect(player.stop).toHaveBeenCalled();
    expect(controller.getState()).toMatchObject({
      phase: "idle",
      activeEngine: null,
      fragments: [],
      fragmentIndex: 0,
    });
    expect(dom.status.textContent).toBe("Lectura detenida.");
    expect(dom.status.dataset.state).toBe("info");
    expect(dom.progressWrap.hidden).toBe(true);
    expect(dom.currentFragment.hidden).toBe(true);
    expect(controller.stop()).toBe(false);

    synth.resolveText("Tercera frase.");
    await flush();
    expect(controller.getState().fragments).toEqual([]);
  });

  it("aplica cambios de velocidad re-sintetizando la frase actual, también tras pausa", async () => {
    const synth = deferredSynthesize();
    const player = makePlayer();
    const splitText = vi.fn(() => ["Primera frase.", "Segunda frase."]);
    ctx = setup({
      workerClient: makeWorkerClient({ synthesizeImpl: synth.synthesize }),
      player,
      splitText,
    });
    const { dom, controller } = ctx;
    dom.toggle.click();
    await flush();

    expect(await controller.play()).toBe(true);
    await flush();
    synth.resolveText("Primera frase.");
    await flush();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("playing");
    expect(synth.entries[0].request.speed).toBe(1);
    expect(synth.synthesize).toHaveBeenCalledTimes(2);
    expect(controller.getState()).toMatchObject({
      continuous: true,
      chunkPage: 1,
      chunkTotal: 1,
    });

    expect(controller.setSpeed(1.5)).toBe(1.5);
    await flush();
    expect(controller.getState()).toMatchObject({
      continuous: true,
      chunkPage: 1,
      chunkTotal: 1,
    });
    expect(synth.synthesize).toHaveBeenCalledTimes(3);
    expect(synth.entries[2].request).toMatchObject({ text: "Primera frase.", speed: 1.5 });
    synth.resolveText("Primera frase.");
    await flush();
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(controller.getState().phase).toBe("playing");
    expect(controller.getState().fragmentIndex).toBe(0);
    expect(synth.synthesize).toHaveBeenCalledTimes(4);

    expect(controller.pause()).toBe(true);
    expect(controller.setSpeed(0.7)).toBe(0.7);
    expect(controller.getState().phase).toBe("paused");
    expect(dom.status.textContent).toContain("Velocidad 0.7×");
    expect(synth.synthesize).toHaveBeenCalledTimes(4);

    expect(await controller.resume()).toBe(true);
    await flush();
    expect(synth.synthesize).toHaveBeenCalledTimes(5);
    expect(synth.entries[4].request).toMatchObject({ text: "Primera frase.", speed: 0.7 });
    synth.resolveText("Primera frase.");
    await flush();
    expect(player.play).toHaveBeenCalledTimes(3);
    expect(controller.getState().phase).toBe("playing");
    expect(synth.synthesize).toHaveBeenCalledTimes(6);

    expect(controller.setSpeed(0.7)).toBe(0.7);
    expect(synth.synthesize).toHaveBeenCalledTimes(6);

    controller.stop({ silent: true });
    expect(dom.status.hidden).toBe(true);
    expect(controller.setSpeed(1)).toBe(1);
  });

  it("pausa durante la síntesis y reanuda cuando llega el audio", async () => {
    const synth = deferredSynthesize();
    const player = makePlayer();
    ctx = setup({
      workerClient: makeWorkerClient({ synthesizeImpl: synth.synthesize }),
      player,
      splitText: () => ["Primera frase."],
    });
    const { controller } = ctx;
    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState().phase).toBe("synthesizing");

    expect(controller.pause()).toBe(true);
    expect(controller.getState().phase).toBe("paused");
    synth.resolveText("Primera frase.");
    await flush();
    expect(player.play).not.toHaveBeenCalled();
    expect(controller.getState().phase).toBe("paused");

    expect(await controller.resume()).toBe(true);
    await flush();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("playing");
    controller.stop({ silent: true });
  });

  it("degradación automática a voz del sistema si Piper no se puede preparar o falla al sintetizar", async () => {
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({
      systemSpeaker,
      splitText: () => ["Hola mundo."],
      workerClient: makeWorkerClient({
        initImpl: async () => {
          throw new Error("WASM no disponible");
        },
      }),
    });
    const { dom, controller, workerClient, voiceCache } = ctx;
    dom.toggle.click();
    await flush();

    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      activeEngine: "system",
      effectiveEngine: "system",
      phase: "playing",
    });
    expect(controller.getState().status).toMatchObject({
      type: "info",
      text: "Piper local no está disponible; usando la voz del sistema.",
    });
    expect(dom.voiceMeta.textContent).toContain("Voz del sistema");
    expect(Array.from(dom.voice.options).map((option) => option.value)).toEqual(["es"]);
    expect(voiceCache.load).toHaveBeenCalledTimes(1);
    expect(workerClient.initializeVoice).toHaveBeenCalledTimes(1);
    expect(workerClient.synthesize).not.toHaveBeenCalled();
    expect(systemSpeaker.speak).toHaveBeenCalledTimes(1);
    expect(systemSpeaker.speak.mock.calls[0][0]).toBe("Hola mundo.");
    expect(systemSpeaker.speak.mock.calls[0][1]).toMatchObject({
      language: "es-ES",
      speed: 1,
    });
    expect(systemSpeaker.speak.mock.calls[0][1].voice).toMatchObject({ voiceURI: "es" });

    speakPending[0].resolve("ended");
    await flush();
    expect(controller.getState().phase).toBe("idle");
    expect(controller.getState().status).toMatchObject({
      type: "success",
      text: "Lectura finalizada.",
    });

    expect(await controller.play()).toBe(true);
    await flush();
    expect(workerClient.initializeVoice).toHaveBeenCalledTimes(1);
    expect(voiceCache.load).toHaveBeenCalledTimes(1);
    expect(systemSpeaker.speak).toHaveBeenCalledTimes(2);
    speakPending[1].resolve("ended");
    await flush();
  });

  it("degradación automática si Piper falla durante la síntesis", async () => {
    const synth = deferredSynthesize();
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({
      systemSpeaker,
      splitText: () => ["Hola mundo."],
      workerClient: makeWorkerClient({ synthesizeImpl: synth.synthesize }),
    });
    const { dom, controller } = ctx;
    dom.toggle.click();
    await flush();

    expect(await controller.play()).toBe(true);
    await flush();
    expect(synth.synthesize).toHaveBeenCalledTimes(1);
    synth.rejectText("Hola mundo.", new Error("falló la inferencia"));
    await flush();
    expect(controller.getState()).toMatchObject({
      activeEngine: "system",
      effectiveEngine: "system",
      phase: "playing",
    });
    expect(controller.getState().status).toMatchObject({
      type: "info",
      text: "Piper falló durante la síntesis; usando la voz del sistema.",
    });
    expect(systemSpeaker.speak).toHaveBeenCalledTimes(1);
    speakPending[0].resolve("ended");
    await flush();
    expect(controller.getState().phase).toBe("idle");
  });

  it("informa de errores si Piper falla con motor explícito, no hay texto o no hay soporte", async () => {
    ctx = setup({
      workerClient: makeWorkerClient({
        initImpl: async () => {
          throw new Error("boom");
        },
      }),
      splitText: () => ["Hola mundo."],
    });
    let { dom, controller, systemSpeaker } = ctx;
    controller.setEngine("piper");
    expect(await controller.play()).toBe(false);
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "idle",
      activeEngine: null,
      effectiveEngine: "piper",
      status: { type: "error", text: "No se pudo preparar la voz Piper: boom" },
    });
    expect(systemSpeaker.speak).not.toHaveBeenCalled();
    expect(dom.status.textContent).toBe("No se pudo preparar la voz Piper: boom");

    controller.destroy();
    ctx = setup({ renderer: makePdfRenderer(""), splitText: () => [] });
    ({ dom, controller } = ctx);
    expect(await controller.play()).toBe(false);
    expect(controller.getState()).toMatchObject({
      phase: "idle",
      status: {
        type: "error",
        text: "No hay texto legible en la selección ni en la página o sección actual.",
      },
    });

    controller.destroy();
    ctx = setup({
      detectSupport: () => false,
      systemSpeaker: makeSystemSpeaker({ supported: false }),
      splitText: () => ["Hola mundo."],
    });
    ({ controller } = ctx);
    expect(await controller.play()).toBe(false);
    expect(controller.getState()).toMatchObject({
      phase: "idle",
      effectiveEngine: null,
      status: { type: "error", text: "Este navegador no permite leer en voz alta." },
    });
    expect(ctx.dom.engineHint.textContent).toContain("no permite leer en voz alta");
  });

  it("lee con la voz del sistema, incluyendo pausa y reanudación", async () => {
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({
      systemSpeaker,
      splitText: () => ["Hola mundo."],
    });
    const { dom, controller, voiceCache, workerClient, player } = ctx;
    controller.setEngine("system");
    dom.toggle.click();
    await flush();

    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "playing",
      activeEngine: "system",
      effectiveEngine: "system",
    });
    expect(voiceCache.load).not.toHaveBeenCalled();
    expect(workerClient.initializeVoice).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
    expect(systemSpeaker.speak).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBeNull();
    expect(dom.status.hidden).toBe(true);

    expect(controller.pause()).toBe(true);
    expect(systemSpeaker.pause).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("paused");
    expect(await controller.resume()).toBe(true);
    expect(systemSpeaker.resume).toHaveBeenCalledTimes(1);
    expect(controller.getState().phase).toBe("playing");

    speakPending[0].resolve("ended");
    await flush();
    expect(controller.getState().phase).toBe("idle");
    expect(controller.getState().status).toMatchObject({ type: "success" });
  });

  it("descarga bajo demanda, muestra progreso, reutiliza caché y elimina la voz", async () => {
    const voiceCache = makeVoiceCache();
    let deferredLoad;
    voiceCache.setLoadHandler(
      (voice, { onProgress }) =>
        new Promise((resolve, reject) => {
          deferredLoad = { voice, onProgress, resolve, reject };
        }),
    );
    ctx = setup({ voiceCache });
    const { dom, controller } = ctx;
    dom.toggle.click();
    await flush();
    expect(dom.download.hidden).toBe(false);
    expect(dom.download.disabled).toBe(false);
    expect(dom.download.textContent).toBe("Descargar voz (~21 MB)");
    expect(dom.clearCache.hidden).toBe(true);

    dom.download.click();
    await flush();
    expect(voiceCache.load).toHaveBeenCalledTimes(1);
    expect(controller.getState().cache).toMatchObject({
      voiceId: "es-ES-davefx-medium",
      downloading: true,
      cached: false,
    });
    expect(dom.status.textContent).toBe("Descargando voz «David»…");
    expect(dom.download.textContent).toBe("Descargando voz…");
    expect(dom.download.disabled).toBe(true);

    deferredLoad.onProgress({
      voiceId: "es-ES-davefx-medium",
      asset: "model",
      loaded: 5,
      total: 10,
      percent: 50,
      fromCache: false,
    });
    expect(dom.status.textContent).toBe("Descargando voz «David» (modelo: 50%)…");
    expect(dom.download.textContent).toBe("Descargando voz… 50%");
    deferredLoad.onProgress({
      voiceId: "es-ES-davefx-medium",
      asset: "tokens",
      loaded: 10,
      total: 10,
      percent: 100,
      fromCache: false,
    });
    expect(dom.status.textContent).toBe("Descargando voz «David» (tokens: 100%)…");
    deferredLoad.onProgress({ fromCache: true });
    expect(dom.status.textContent).toBe("Cargando voz «David» desde la caché…");

    voiceCache.cached.add("es-ES-davefx-medium");
    deferredLoad.resolve({ model: new ArrayBuffer(4), tokens: new ArrayBuffer(2) });
    await flush();
    expect(controller.getState().cache).toMatchObject({
      voiceId: "es-ES-davefx-medium",
      downloading: false,
      cached: true,
    });
    expect(dom.status.dataset.state).toBe("success");
    expect(dom.status.textContent).toBe("Voz «David» descargada y lista para usarse sin conexión.");
    expect(dom.download.textContent).toBe("Voz en caché");
    expect(dom.download.disabled).toBe(true);
    expect(dom.clearCache.hidden).toBe(false);
    expect(dom.voiceMeta.textContent).toContain("En caché");

    dom.clearCache.click();
    await flush();
    expect(voiceCache.delete).toHaveBeenCalledTimes(1);
    expect(controller.getState().cache.cached).toBe(false);
    expect(dom.status.textContent).toBe("Voz «David» eliminada de la caché.");
    expect(dom.clearCache.hidden).toBe(true);
    expect(dom.download.hidden).toBe(false);
    expect(dom.download.textContent).toBe("Descargar voz (~21 MB)");
    expect(dom.download.disabled).toBe(false);
    expect(dom.voiceMeta.textContent).not.toContain("En caché");
  });

  it("gestiona voz ya cacheada y errores de descarga y borrado", async () => {
    const voiceCache = makeVoiceCache({ initialCached: true });
    ctx = setup({ voiceCache });
    let { dom, controller } = ctx;
    dom.toggle.click();
    await flush();
    expect(dom.download.textContent).toBe("Voz en caché");
    expect(dom.clearCache.hidden).toBe(false);
    expect(controller.getState().cache).toMatchObject({ cached: true });
    expect(await controller.downloadSelectedVoice()).toBe(true);
    expect(voiceCache.load).not.toHaveBeenCalled();
    expect(dom.status.textContent).toBe("La voz «David» ya está guardada para usar sin conexión.");

    voiceCache.delete.mockRejectedValueOnce(new Error("bloqueado"));
    expect(await controller.removeSelectedVoiceFromCache()).toBe(false);
    expect(dom.status.dataset.state).toBe("error");
    expect(dom.status.textContent).toBe("No se pudo eliminar la voz de la caché: bloqueado");

    controller.destroy();
    const failingCache = makeVoiceCache();
    failingCache.setLoadHandler(async () => {
      throw new Error("sin red");
    });
    ctx = setup({ voiceCache: failingCache });
    ({ dom, controller } = ctx);
    dom.toggle.click();
    await flush();
    expect(await controller.downloadSelectedVoice()).toBe(false);
    expect(controller.getState().cache).toMatchObject({
      downloading: false,
      checking: false,
      cached: false,
    });
    expect(dom.status.dataset.state).toBe("error");
    expect(dom.status.textContent).toBe("No se pudo descargar la voz: sin red");
    expect(dom.download.disabled).toBe(false);
    expect(dom.download.textContent).toBe("Descargar voz (~21 MB)");
  });

  it("no descarga si el motor no es Piper o ya está descargando", async () => {
    let resolveLoad;
    const voiceCache = makeVoiceCache();
    voiceCache.setLoadHandler(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    ctx = setup({ voiceCache });
    const { dom, controller } = ctx;
    dom.toggle.click();
    await flush();
    const firstDownload = controller.downloadSelectedVoice();
    await flush();
    expect(await controller.downloadSelectedVoice()).toBe(false);
    expect(voiceCache.load).toHaveBeenCalledTimes(1);

    resolveLoad({ model: new ArrayBuffer(2), tokens: new ArrayBuffer(2) });
    await expect(firstDownload).resolves.toBe(true);

    controller.setEngine("system");
    expect(await controller.downloadSelectedVoice()).toBe(false);
    expect(await controller.removeSelectedVoiceFromCache()).toBe(false);
  });

  it("resetea el documento, refresca la vista previa y destruye listeners y worker", async () => {
    const renderer = makePdfRenderer("Texto del documento.");
    const options = { renderer, splitText: () => ["Texto del documento."] };
    ctx = setup(options);
    const { dom, controller, workerClient, player, systemSpeaker, getRenderer } = ctx;
    dom.toggle.click();
    await flush();
    expect(dom.sourceLabel.textContent).toBe("Página 1 de 1");

    options.currentRenderer = null;
    getRenderer.mockImplementation(() => null);
    controller.resetDocument();
    await flush();
    expect(controller.getState().source).toBeNull();
    expect(dom.sourceLabel.textContent).toBe("Sin documento");

    options.currentRenderer = renderer;
    getRenderer.mockImplementation(() => renderer);
    const preview = await controller.refreshSourcePreview();
    expect(preview).toMatchObject({ text: "Texto del documento.", kind: "document" });
    controller.syncUi();
    expect(dom.sourceLabel.textContent).toBe("Página 1 de 1");

    dom.close.click();
    expect(controller.getState().open).toBe(false);
    controller.destroy();
    expect(systemSpeaker.unsubscribes[0]).toHaveBeenCalled();
    expect(workerClient.terminate).toHaveBeenCalledTimes(1);
    expect(player.destroy).toHaveBeenCalledTimes(1);
    dom.toggle.click();
    expect(controller.getState().open).toBe(false);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dom.root.hidden).toBe(true);
  });

  it("tolera errores de extracción de texto y renderer ausente", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const renderer = {
      type: "pdf",
      isLoaded: () => true,
      getCurrentPage: () => 1,
      getPdfDoc: () => ({
        numPages: 1,
        getPage: async () => {
          throw new Error("página rota");
        },
      }),
    };
    ctx = setup({ renderer });
    const { dom, controller, getRenderer } = ctx;
    await controller.refreshSourcePreview();
    expect(controller.getState().source).toBeNull();
    expect(warn).toHaveBeenCalled();

    getRenderer.mockImplementation(() => {
      throw new Error("sin renderer");
    });
    expect(await controller.refreshSourcePreview().catch((error) => error.message)).toBe(
      "sin renderer",
    );

    expect(await controller.play()).toBe(false);
    expect(controller.getState().phase).toBe("idle");
    expect(dom.status.dataset.state).toBe("error");
  });

  it("gestiona la pausa entre reanudación y finalización de la lectura", async () => {
    const player = makePlayer();
    const splitText = vi.fn(() => ["Primera frase.", "Segunda frase."]);
    ctx = setup({
      player,
      splitText,
      workerClient: makeWorkerClient({
        synthesizeImpl: async () => ({
          samples: new Float32Array([0.1]),
          sampleRate: 22050,
        }),
      }),
    });
    const { controller, dom } = ctx;
    dom.toggle.click();
    await flush();
    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState().phase).toBe("playing");

    expect(controller.pause()).toBe(true);
    expect(controller.pause()).toBe(false);
    expect(await controller.play()).toBe(true);
    expect(controller.getState().phase).toBe("playing");
    expect(await controller.resume()).toBe(false);

    player.finish("stopped");
    await flush();
    expect(controller.getState().phase).toBe("playing");

    controller.stop({ silent: true });
    expect(await controller.resume()).toBe(false);
    expect(controller.pause()).toBe(false);
  });

  it("usa la división de texto por defecto y limita el texto de la vista previa", async () => {
    const renderer = makePdfRenderer(
      "Primera frase. Segunda frase con bastante contenido para la vista previa.",
    );
    ctx = setup({ renderer });
    const { dom, controller } = ctx;
    dom.toggle.click();
    await flush();
    expect(dom.sourceLabel.textContent).toBe("Página 1 de 1");
    expect(splitTtsText("Hola. Mundo.")).toHaveLength(1);
    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState().fragments.length).toBeGreaterThanOrEqual(1);
    controller.stop({ silent: true });
  });

  it("narra de forma continua entre páginas, resalta cada frase y sincroniza la posición", async () => {
    const pageTexts = [
      [
        "Esta es la primera frase larga que pertenece a la página uno.",
        "Esta es la segunda frase larga que pertenece a la página uno.",
      ],
      ["Esta es la primera frase larga que pertenece a la página dos."],
    ];
    const renderer = makePagedDomRenderer(pageTexts);
    const highlighter = { show: vi.fn(), clear: vi.fn() };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    const pageEvents = [];
    const onPageSync = (event) => pageEvents.push(event.detail);
    document.addEventListener("kreader:page-sync", onPageSync);
    try {
      ctx = setup({ renderer, systemSpeaker, highlighter, splitText: splitTtsText });
      const { controller } = ctx;
      renderer.paint(1);
      controller.setEngine("system");

      expect(await controller.play()).toBe(true);
      await flush();
      expect(controller.getState()).toMatchObject({
        phase: "playing",
        activeEngine: "system",
        continuous: true,
        chunkPage: 1,
        chunkTotal: 2,
        source: { label: "Página 1 de 2", kind: "document" },
      });
      expect(speakPending[0].text).toBe(pageTexts[0][0]);
      expect(highlighter.show).toHaveBeenCalledTimes(1);
      const firstRanges = highlighter.show.mock.calls[0][0];
      expect(firstRanges).toHaveLength(1);
      expect(firstRanges[0].range.toString()).toContain("Esta es la primera frase larga");

      speakPending[0].resolve("ended");
      await flush();
      expect(controller.getState().fragmentIndex).toBe(1);
      expect(speakPending[1].text).toBe(pageTexts[0][1]);
      expect(highlighter.show).toHaveBeenCalledTimes(2);

      speakPending[1].resolve("ended");
      await flush();
      expect(renderer.renderPage).toHaveBeenCalledWith(2);
      expect(pageEvents.some((detail) => detail.page === 2 && detail.total === 2)).toBe(true);
      expect(controller.getState()).toMatchObject({
        phase: "playing",
        continuous: true,
        chunkPage: 2,
        chunkTotal: 2,
        fragmentIndex: 0,
        source: { label: "Página 2 de 2", kind: "document" },
      });
      expect(speakPending[2].text).toBe(pageTexts[1][0]);
      expect(highlighter.show).toHaveBeenCalledTimes(3);
      const pageTwoRange = highlighter.show.mock.calls[2][0][0].range;
      expect(pageTwoRange.toString()).toContain("página dos");

      speakPending[2].resolve("ended");
      await flush();
      expect(controller.getState()).toMatchObject({
        phase: "idle",
        fragments: [],
        fragmentIndex: 0,
        continuous: false,
        status: { type: "success", text: "Lectura finalizada." },
      });
      expect(highlighter.clear).toHaveBeenCalled();
    } finally {
      document.removeEventListener("kreader:page-sync", onPageSync);
    }
  });

  it("detiene la narración continua desde el botón Detener y limpia el resaltado", async () => {
    const pageTexts = [
      ["Primera frase suficientemente larga para leerse completa en la página uno."],
      ["Segunda frase suficientemente larga para leerse completa en la página dos."],
    ];
    const renderer = makePagedDomRenderer(pageTexts);
    const highlighter = { show: vi.fn(), clear: vi.fn() };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({ renderer, systemSpeaker, highlighter, splitText: splitTtsText });
    const { controller, dom } = ctx;
    controller.setEngine("system");

    expect(await controller.play()).toBe(true);
    await flush();
    expect(speakPending).toHaveLength(1);
    dom.stop.click();
    expect(systemSpeaker.stop).toHaveBeenCalled();
    expect(controller.getState()).toMatchObject({
      phase: "idle",
      fragments: [],
      continuous: false,
      activeEngine: null,
      status: { type: "info", text: "Lectura detenida." },
    });
    expect(highlighter.clear).toHaveBeenCalled();
    expect(dom.stop.disabled).toBe(true);

    speakPending[0].resolve("ended");
    await flush();
    expect(renderer.renderPage).not.toHaveBeenCalled();
    expect(speakPending).toHaveLength(1);
  });

  it("inicia la selección desde su posición en el documento y continúa con el resto", async () => {
    const renderer = {
      type: "pdf",
      isLoaded: () => true,
      getCurrentPage: () => 1,
      getNarrationPage: () => 1,
      getPdfDoc: () => ({ numPages: 1 }),
      // El proxy estable del lector expone getView aunque el documento sea PDF.
      getView: () => null,
    };
    const highlighter = { show: vi.fn(), clear: vi.fn() };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({ renderer, systemSpeaker, highlighter, splitText: splitTtsText });
    const { controller } = ctx;
    const layer = document.getElementById("text-layer");
    layer.dataset.pageNumber = "1";
    layer.innerHTML = `
      <span>Inicio de la página anterior.</span>
      <span>Texto seleccionado que debe leerse primero.</span>
      <span>Resto final de la página que debe continuar.</span>
    `;
    const spans = layer.querySelectorAll("span");
    const range = document.createRange();
    range.setStart(spans[1].firstChild, 0);
    range.setEnd(spans[2].firstChild, spans[2].firstChild.nodeValue.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    controller.setEngine("system");

    expect(await controller.speakSelection("Texto seleccionado que debe leerse primero.")).toBe(
      true,
    );
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "playing",
      continuous: true,
      source: { label: "Página 1 de 1", kind: "document" },
    });
    expect(speakPending[0].text).toMatch(/^Texto seleccionado/);
    expect(speakPending[0].text).not.toContain("Inicio de la página anterior");
    expect(controller.getState().source.text).toContain("Resto final de la página");
    expect(highlighter.show).toHaveBeenCalled();
    const highlighted = highlighter.show.mock.calls[0][0][0].range.toString();
    expect(highlighted).toContain("Texto seleccionado");
    expect(highlighted).not.toContain("Inicio de la página anterior");

    speakPending[0].resolve("ended");
    await flush();
    expect(speakPending[1].text).toContain("Resto final de la página");
    expect(speakPending[1].text).not.toContain("Inicio de la página anterior");

    controller.stop();
    selection.removeAllRanges();
  });

  it("lee solo el término consultado desde el diccionario sin recorrer el documento", async () => {
    const renderer = makePagedDomRenderer([
      ["Texto de la página que no debe narrarse desde el diccionario."],
      ["Texto de otra página."],
    ]);
    const highlighter = { show: vi.fn(), clear: vi.fn() };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({ renderer, systemSpeaker, highlighter, splitText: splitTtsText });
    const { controller, dom } = ctx;
    renderer.paint(1);
    controller.setEngine("system");

    expect(await controller.speakTerm("perro")).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "playing",
      continuous: false,
      source: { label: "Término consultado", text: "perro", kind: "selection" },
      fragments: ["perro"],
      chunkTotal: 0,
    });
    expect(speakPending[0].text).toBe("perro");
    expect(renderer.renderPage).not.toHaveBeenCalled();
    expect(highlighter.show).not.toHaveBeenCalled();

    speakPending[0].resolve("ended");
    await flush();
    expect(controller.getState().phase).toBe("idle");
    expect(dom.currentFragment.hidden).toBe(true);
  });

  it("narra un EPUB avanzando por secciones y sincroniza la página global real", async () => {
    const docs = [
      document.implementation.createHTMLDocument("seccion-1"),
      document.implementation.createHTMLDocument("seccion-2"),
    ];
    docs[0].body.innerHTML = "<p>Primera sección del libro.</p>";
    docs[1].body.innerHTML = "<p>Segunda sección del libro.</p>";
    let currentSection = 0;
    const renderer = {
      type: "epub",
      totalPages: 4,
      isLoaded: () => true,
      getCurrentPage: () => (currentSection === 0 ? 1 : 3),
      getCurrentSection: () => currentSection,
      getTotalSections: () => 2,
      getNarrationLabel: () => (currentSection === 0 ? "Sección 1 de 2" : "Sección 2 de 2"),
      getView: () => ({
        renderer: {
          getContents: () => [{ index: currentSection, doc: docs[currentSection] }],
        },
      }),
      getBook: () => ({ sections: [{}, {}] }),
      renderPage: vi.fn(),
      goToNextSection: vi.fn(async () => {
        if (currentSection >= 1) return false;
        currentSection = 1;
        return true;
      }),
    };
    const highlighter = { show: vi.fn(), clear: vi.fn() };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    const pageEvents = [];
    const onPageSync = (event) => pageEvents.push(event.detail);
    document.addEventListener("kreader:page-sync", onPageSync);
    try {
      ctx = setup({ renderer, systemSpeaker, highlighter, splitText: splitTtsText });
      const { controller } = ctx;
      controller.setEngine("system");

      expect(await controller.play()).toBe(true);
      await flush();
      expect(controller.getState()).toMatchObject({
        phase: "playing",
        continuous: true,
        chunkPage: 1,
        chunkTotal: 4,
        source: { label: "Sección 1 de 2", kind: "document" },
      });
      expect(speakPending[0].text).toBe("Primera sección del libro.");
      expect(renderer.goToNextSection).not.toHaveBeenCalled();
      expect(renderer.renderPage).not.toHaveBeenCalled();
      expect(highlighter.show).toHaveBeenCalledTimes(1);
      const firstRange = highlighter.show.mock.calls[0][0][0];
      expect(firstRange.range.toString()).toBe("Primera sección del libro.");
      expect(firstRange.doc).toBe(docs[0]);

      speakPending[0].resolve("ended");
      await flush();
      expect(renderer.goToNextSection).toHaveBeenCalledTimes(1);
      expect(pageEvents).toContainEqual({ page: 3, total: 4 });
      expect(controller.getState()).toMatchObject({
        phase: "playing",
        continuous: true,
        chunkPage: 3,
        chunkTotal: 4,
        source: { label: "Sección 2 de 2", kind: "document" },
      });
      expect(speakPending[1].text).toBe("Segunda sección del libro.");
      const secondRange = highlighter.show.mock.calls[1][0][0];
      expect(secondRange.range.toString()).toBe("Segunda sección del libro.");
      expect(secondRange.doc).toBe(docs[1]);

      speakPending[1].resolve("ended");
      await flush();
      expect(controller.getState()).toMatchObject({
        phase: "idle",
        continuous: false,
        status: { type: "success", text: "Lectura finalizada." },
      });
      expect(renderer.goToNextSection).toHaveBeenCalledTimes(2);
      expect(renderer.renderPage).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("kreader:page-sync", onPageSync);
    }
  });

  it("en modo scroll narra la página PDF visible y no una página anterior", async () => {
    const renderer = {
      type: "pdf",
      totalPages: 2,
      isLoaded: () => true,
      getCurrentPage: () => 1,
      getPdfDoc: () => ({
        numPages: 2,
        getPage: async (pageNumber) => ({
          getTextContent: async () => ({
            items: [
              {
                str:
                  pageNumber === 1
                    ? "Contenido oculto de la página uno."
                    : "Contenido visible de la página dos.",
              },
            ],
          }),
        }),
      }),
      getView: () => null,
    };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({ renderer, systemSpeaker, splitText: splitTtsText });
    const { controller } = ctx;

    const scroll = document.createElement("div");
    scroll.id = "scroll-container";
    scroll.innerHTML = `
      <div id="scroll-page-1" data-page="1">
        <div class="textLayer" data-page-number="1"><span id="pdf-old-page">Contenido oculto de la página uno.</span></div>
      </div>
      <div id="scroll-page-2" data-page="2">
        <div class="textLayer" data-page-number="2"><span>Contenido visible de la página dos.</span></div>
      </div>
    `;
    document.querySelector(".pdfviewer").appendChild(scroll);
    const rect = (left, top, width, height) => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON() {
        return this;
      },
    });
    document.querySelector(".pdfviewer").getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.getElementById("scroll-page-1").getBoundingClientRect = () => rect(0, -750, 800, 600);
    document.getElementById("scroll-page-2").getBoundingClientRect = () => rect(0, 0, 800, 600);

    const selection = window.getSelection();
    const staleRange = document.createRange();
    staleRange.selectNodeContents(document.getElementById("pdf-old-page"));
    selection.removeAllRanges();
    selection.addRange(staleRange);
    controller.setEngine("system");
    try {
      expect(await controller.play()).toBe(true);
      await flush();
      expect(controller.getState()).toMatchObject({
        phase: "playing",
        continuous: true,
        source: { label: "Página 2 de 2", kind: "document" },
      });
      expect(speakPending[0].text).toBe("Contenido visible de la página dos.");
      expect(speakPending[0].text).not.toContain("página uno");
      controller.stop();
    } finally {
      selection.removeAllRanges();
    }
  });

  it("en EPUB narra solo la página visible e ignora una selección de otra página", async () => {
    const doc = document.implementation.createHTMLDocument("epub-visible");
    doc.body.innerHTML = `
      <p id="hidden-paragraph">Párrafo de otra página.</p>
      <p id="visible-paragraph">Párrafo visible en pantalla.</p>
    `;
    const visibleParagraph = doc.getElementById("visible-paragraph");
    const visibleRange = doc.createRange();
    visibleRange.selectNodeContents(visibleParagraph);
    const hiddenParagraph = doc.getElementById("hidden-paragraph");
    const staleRange = doc.createRange();
    staleRange.selectNodeContents(hiddenParagraph);
    doc.getSelection = () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => staleRange,
      toString: () => "Párrafo de otra página.",
    });

    const renderer = {
      type: "epub",
      totalPages: 3,
      isLoaded: () => true,
      getCurrentPage: () => 1,
      getVisibleRange: () => visibleRange,
      getCurrentSection: () => 0,
      getTotalSections: () => 1,
      getNarrationLabel: () => "Sección 1 de 1",
      getView: () => ({ renderer: { getContents: () => [{ doc }] } }),
      getBook: () => ({ sections: [{}] }),
      renderPage: vi.fn(),
      goToNextSection: vi.fn(async () => false),
    };
    const speakPending = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            speakPending.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({ renderer, systemSpeaker, splitText: splitTtsText });
    const { controller } = ctx;
    controller.setEngine("system");

    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "playing",
      continuous: true,
      source: { label: "Sección 1 de 1", kind: "document" },
    });
    expect(speakPending[0].text).toBe("Párrafo visible en pantalla.");
    expect(speakPending[0].text).not.toContain("otra página");
    controller.stop();
  });

  it("detecta automáticamente el idioma del texto y elige la voz Piper adecuada", async () => {
    const workerClient = makeWorkerClient();
    ctx = setup({ workerClient });
    const { controller } = ctx;

    expect(await controller.speakTerm("Hello, how are you?")).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      detectedLanguage: "en-US",
      settings: { voiceId: "es-ES-davefx-medium" },
    });
    expect(workerClient.initializeVoice.mock.calls[0][0]).toMatchObject({
      language: "en-US",
    });
    expect(workerClient.synthesize.mock.calls[0][0]).toMatchObject({
      text: "Hello, how are you?",
    });
    controller.stop({ silent: true });

    expect(await controller.speakTerm("こんにちは")).toBe(true);
    await flush();
    expect(controller.getState().detectedLanguage).toBe("ja-JP");
    expect(workerClient.initializeVoice.mock.calls[1][0]).toMatchObject({
      language: "ja-JP",
    });
    controller.stop({ silent: true });
  });

  it("muestra el idioma y la voz detectados durante la lectura sin cambiar la voz guardada", async () => {
    const workerClient = makeWorkerClient();
    ctx = setup({
      workerClient,
      initialStorage: {
        [TTS_SETTINGS_KEY]: JSON.stringify({
          engine: "piper",
          speed: 1,
          voiceId: "es-ES-davefx-medium",
          systemVoiceURI: "",
        }),
      },
    });
    const { controller, dom, storage } = ctx;
    dom.toggle.click();
    await flush();
    expect(dom.language.value).toBe("es-ES");
    expect(dom.voice.value).toBe("es-ES-davefx-medium");

    expect(await controller.speakTerm("こんにちは")).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      phase: "playing",
      detectedLanguage: "ja-JP",
      settings: { voiceId: "es-ES-davefx-medium" },
    });
    expect(dom.language.value).toBe("ja-JP");
    expect(dom.voice.value).toBe("ja-JP-hi_fi_captain-medium");
    expect(
      Array.from(dom.voice.options).every((option) => option.value.startsWith("ja-JP-")),
    ).toBe(true);
    expect(dom.voiceMeta.textContent).toContain("日本語");
    expect(readSettings(storage).voiceId).toBe("es-ES-davefx-medium");

    controller.stop({ silent: true });
    expect(dom.language.value).toBe("es-ES");
    expect(dom.voice.value).toBe("es-ES-davefx-medium");

    // Repetir el mismo idioma tras detener también debe reflejar el idioma activo.
    expect(await controller.speakTerm("こんにちは")).toBe(true);
    await flush();
    expect(dom.language.value).toBe("ja-JP");
    expect(dom.voice.value).toBe("ja-JP-hi_fi_captain-medium");
    controller.stop({ silent: true });
  });

  it("detecta el idioma también con la voz del sistema sin depender del idioma elegido", async () => {
    const pendingSpeak = [];
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(
        (text) =>
          new Promise((resolve) => {
            pendingSpeak.push({ text, resolve });
          }),
      ),
    });
    ctx = setup({
      systemSpeaker,
      initialStorage: {
        [TTS_SETTINGS_KEY]: JSON.stringify({
          engine: "system",
          speed: 1,
          voiceId: "es-ES-davefx-medium",
          systemVoiceURI: "es",
        }),
      },
    });
    const { controller, dom, storage } = ctx;
    dom.toggle.click();
    await flush();
    controller.setEngine("system");
    controller.setSystemVoice("es");

    expect(await controller.speakTerm("This is an English sentence.")).toBe(true);
    await flush();
    expect(systemSpeaker.speak.mock.calls[0][1]).toMatchObject({
      language: "en-US",
      voice: expect.objectContaining({ voiceURI: "en" }),
    });
    expect(controller.getState()).toMatchObject({
      detectedLanguage: "en-US",
      phase: "playing",
    });
    expect(dom.language.value).toBe("en-US");
    expect(dom.voice.value).toBe("en");
    expect(dom.voiceMeta.textContent).toContain("English");
    expect(readSettings(storage).systemVoiceURI).toBe("es");

    pendingSpeak[0].resolve("ended");
    await flush();
    expect(dom.language.value).toBe("es-ES");
    expect(dom.voice.value).toBe("es");
    expect(readSettings(storage).systemVoiceURI).toBe("es");
  });

  it("usa la voz del sistema correspondiente al idioma detectado de un documento", async () => {
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(async () => "ended"),
      voices: [
        ...SYSTEM_VOICES,
        { name: "Français", lang: "fr-FR", voiceURI: "fr" },
      ],
    });
    ctx = setup({
      renderer: makePdfRenderer("Bonjour, comment allez-vous ?"),
      systemSpeaker,
      splitText: splitTtsText,
    });
    const { controller } = ctx;
    controller.setEngine("system");

    expect(await controller.play()).toBe(true);
    await flush();
    expect(controller.getState()).toMatchObject({
      detectedLanguage: "fr-FR",
      source: { kind: "document" },
    });
    expect(systemSpeaker.speak.mock.calls[0][1]).toMatchObject({
      language: "fr-FR",
      voice: expect.objectContaining({ voiceURI: "fr" }),
    });
    controller.stop({ silent: true });
  });

  it("usa la voz manual si el idioma detectado no tiene voz del sistema instalada", async () => {
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(async () => "ended"),
    });
    ctx = setup({
      renderer: makePdfRenderer("Bonjour, comment allez-vous ?"),
      systemSpeaker,
      splitText: splitTtsText,
    });
    const { controller } = ctx;
    controller.setEngine("system");
    controller.setSystemVoice("es");

    expect(await controller.play()).toBe(true);
    await flush();
    expect(systemSpeaker.speak.mock.calls[0][1]).toMatchObject({
      language: "es-ES",
      voice: expect.objectContaining({ voiceURI: "es" }),
    });
    expect(controller.getState().status?.type).not.toBe("error");
    controller.stop({ silent: true });
  });

  it("no envía un idioma detectado sin voces instaladas al sistema", async () => {
    const systemSpeaker = makeSystemSpeaker({
      speakImpl: vi.fn(async () => "ended"),
      voices: [],
    });
    ctx = setup({ systemSpeaker });
    const { controller } = ctx;
    controller.setEngine("system");

    expect(await controller.speakTerm("Hello, how are you?")).toBe(true);
    await flush();
    expect(systemSpeaker.speak.mock.calls[0][1]).toMatchObject({
      language: "es-ES",
      voice: null,
    });
    controller.stop({ silent: true });
  });

  it("reintenta con la voz manual si el sistema rechaza la voz del idioma detectado", async () => {
    const speakImpl = vi
      .fn()
      .mockResolvedValueOnce("error")
      .mockResolvedValue("ended");
    const systemSpeaker = makeSystemSpeaker({ speakImpl });
    ctx = setup({ systemSpeaker });
    const { controller } = ctx;
    controller.setEngine("system");

    expect(await controller.speakTerm("This is an English sentence.")).toBe(true);
    await flush();
    expect(speakImpl).toHaveBeenCalledTimes(2);
    expect(speakImpl.mock.calls[0][1]).toMatchObject({ language: "en-US" });
    expect(speakImpl.mock.calls[1][1]).toMatchObject({ language: "es-ES" });
    expect(controller.getState().status?.type).not.toBe("error");
  });

});
