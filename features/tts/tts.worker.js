/**
 * Worker de síntesis local: Piper (modelo de voz) + sherpa-onnx (inferencia
 * WASM). Las voces latinas usan piper-phonemize (espeak-ng) y las japonesas
 * usan un fonemizador OpenJTalk WASM bajo demanda. Los codepoints de fonemas
 * se calculan en JS y se pasan al motor.
 */

import { t } from "../../shared/i18n/index.js";
import { loadJapanesePhonemizer } from "./japanesePhonemizer.js";

const state = {
  runtimeKey: null,
  runtimeBase: null,
  piperModule: null,
  piper: null,
  sherpaModule: null,
  createOfflineTts: null,
  tts: null,
  voice: null,
  japanese: null,
  japaneseBaseUrl: null,
};

let runtimePromise = null;

function postProgress(id, stage, message) {
  self.postMessage({ id, type: "progress", stage, message });
}

async function fetchText(url, locale) {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(t("tts.runtimeLoadFailed", { status: response.status, url }, locale));
  }
  const text = await response.text();
  const contentType = String(response.headers?.get?.("content-type") || "").toLowerCase();
  if (contentType.includes("text/html") || /^\s*<(?:!doctype\s+html|html[\s>])/i.test(text)) {
    throw new Error(t("tts.runtimeHtmlResponse", { url }, locale));
  }
  return text;
}

function loadEmscriptenModule(glueSource, Module, urlForError, locale) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    Module.onRuntimeInitialized = () => {
      if (settled) return;
      settled = true;
      resolve(Module);
    };
    Module.onAbort = (reason) => {
      fail(
        new Error(
          t(
            "tts.wasmAborted",
            {
              reason: reason || t("tts.unknownAbortReason", {}, locale),
              url: urlForError,
            },
            locale,
          ),
        ),
      );
    };
    try {
      // El glue de Emscripten es un script clásico; se evalúa aislado con su
      // propio objeto Module para que no comparta estado global entre módulos.
      new Function("Module", glueSource)(Module);
    } catch (error) {
      fail(error);
    }
  });
}

async function ensureRuntime(runtimeBaseUrl, locale) {
  if (state.runtimeKey === runtimeBaseUrl && state.piper && state.createOfflineTts) {
    return state;
  }
  if (runtimePromise && state.runtimeKey === runtimeBaseUrl) return runtimePromise;

  const base = new URL(runtimeBaseUrl || "./tts-runtime/", self.location?.href).href;
  const piperBase = new URL("piper-phonemize/", base).href;
  state.runtimeKey = base;
  state.runtimeBase = base;

  runtimePromise = (async () => {
    const [sherpaGlue, sherpaApi, piperGlue, piperApi] = await Promise.all([
      fetchText(new URL("sherpa-onnx-wasm-main-tts.js", base).href, locale),
      fetchText(new URL("sherpa-onnx-tts.js", base).href, locale),
      fetchText(new URL("piper-phonemize-wasm-main.js", piperBase).href, locale),
      fetchText(new URL("piper-phonemize.js", piperBase).href, locale),
    ]);

    const sherpaModule = {
      locateFile: (file) => new URL(file, base).href,
    };
    const piperModule = {
      locateFile: (file) => new URL(file, piperBase).href,
    };

    await Promise.all([
      loadEmscriptenModule(sherpaGlue, sherpaModule, "sherpa-onnx", locale),
      loadEmscriptenModule(piperGlue, piperModule, "piper-phonemize", locale),
    ]);

    const createOfflineTts = new Function(
      "Module",
      "process",
      "module",
      `${sherpaApi}\n; return createOfflineTts;`,
    )(sherpaModule, undefined, { exports: {} });

    const piperHelpers = new Function(
      "Module",
      `${piperApi}\n; return { piperPhonemizeInitialize, piperPhonemize };`,
    )(piperModule);

    const initialized = piperHelpers.piperPhonemizeInitialize();
    if (initialized < 0) {
      throw new Error(t("tts.piperPhonemizeInitFailed", {}, locale));
    }

    state.sherpaModule = sherpaModule;
    state.createOfflineTts = createOfflineTts;
    state.piperModule = piperModule;
    state.piper = piperHelpers;
    return state;
  })().catch((error) => {
    runtimePromise = null;
    state.runtimeKey = null;
    throw error;
  });

  return runtimePromise;
}

async function ensureJapanesePhonemizer(id, locale) {
  const jaBase = new URL("ja/", state.runtimeBase).href;
  if (state.japanese && state.japaneseBaseUrl === jaBase) return state.japanese;
  postProgress(id, "phonemizer", t("tts.jaPhonemizerLoading", {}, locale));
  const phonemizer = await loadJapanesePhonemizer({
    locale,
    baseUrl: jaBase,
    onProgress: ({ message } = {}) => {
      if (message) postProgress(id, "phonemizer", message);
    },
  });
  if (state.japanese) state.japanese.dispose?.();
  state.japanese = phonemizer;
  state.japaneseBaseUrl = jaBase;
  return phonemizer;
}

function unlinkIfExists(module, path) {
  try {
    module.FS_unlink(path);
  } catch {
    // El archivo no existe todavía.
  }
}

function buildVitsConfig(voice) {
  const inference = voice?.inference || {};
  return {
    offlineTtsModelConfig: {
      offlineTtsVitsModelConfig: {
        model: "/model.onnx",
        lexicon: "",
        tokens: "/tokens.txt",
        dataDir: "/",
        noiseScale: Number.isFinite(Number(inference.noiseScale))
          ? Number(inference.noiseScale)
          : 0.667,
        noiseScaleW: Number.isFinite(Number(inference.noiseScaleW))
          ? Number(inference.noiseScaleW)
          : 0.8,
        lengthScale: Number.isFinite(Number(inference.lengthScale))
          ? Number(inference.lengthScale)
          : 1.0,
      },
      offlineTtsMatchaModelConfig: {
        acousticModel: "",
        vocoder: "",
        lexicon: "",
        tokens: "",
        dataDir: "",
        noiseScale: 0.667,
        lengthScale: 1.0,
      },
      offlineTtsKokoroModelConfig: {
        model: "",
        voices: "",
        tokens: "",
        dataDir: "",
        lengthScale: 1.0,
        lexicon: "",
        lang: "",
      },
      offlineTtsKittenModelConfig: {
        model: "",
        voices: "",
        tokens: "",
        dataDir: "",
        lengthScale: 1.0,
        lexicon: "",
      },
      offlineTtsZipVoiceModelConfig: {
        tokens: "",
        encoder: "",
        decoder: "",
        vocoder: "",
        dataDir: "",
        lexicon: "",
        featScale: 0.1,
        tShift: 0.5,
        targetRms: 0.1,
        guidanceScale: 1.0,
      },
      offlineTtsPocketModelConfig: {
        lmFlow: "",
        lmMain: "",
        encoder: "",
        decoder: "",
        textConditioner: "",
        vocabJson: "",
        tokenScoresJson: "",
        voiceEmbeddingCacheCapacity: 50,
      },
      offlineTtsSupertonicModelConfig: {
        durationPredictor: "",
        textEncoder: "",
        vectorEstimator: "",
        vocoder: "",
        ttsJson: "",
        unicodeIndexer: "",
        voiceStyle: "",
      },
      numThreads: 1,
      debug: 0,
      provider: "cpu",
    },
    ruleFsts: "",
    ruleFars: "",
    maxNumSentences: 1,
  };
}

async function initVoice(message) {
  const { id, voice, locale } = message;
  if (!voice?.id) throw new Error(t("tts.invalidInitVoice", {}, locale));
  if (!(message.model instanceof ArrayBuffer) || message.model.byteLength === 0) {
    throw new Error(t("tts.emptyVoiceModel", {}, locale));
  }
  if (!(message.tokens instanceof ArrayBuffer) || message.tokens.byteLength === 0) {
    throw new Error(t("tts.emptyVoiceTokens", {}, locale));
  }

  postProgress(id, "runtime", t("tts.loadingEngine", {}, locale));
  await ensureRuntime(message.runtimeBaseUrl, locale);
  if (voice.phonemeVoice === "ja") await ensureJapanesePhonemizer(id, locale);

  postProgress(id, "voice", t("tts.preparingVoiceNamed", { name: voice.name || voice.id }, locale));
  const module = state.sherpaModule;
  if (state.tts) {
    try {
      state.tts.free?.();
    } catch {
      // La instancia anterior pudo haberse liberado ya.
    }
    state.tts = null;
    state.voice = null;
  }

  unlinkIfExists(module, "/model.onnx");
  unlinkIfExists(module, "/tokens.txt");
  module.FS_createDataFile("/", "model.onnx", new Uint8Array(message.model), true, true, true);
  module.FS_createDataFile("/", "tokens.txt", new Uint8Array(message.tokens), true, true, true);

  const tts = state.createOfflineTts(module, buildVitsConfig(voice));
  if (!tts) throw new Error(t("tts.piperCreateFailed", {}, locale));

  state.tts = tts;
  state.voice = voice;
  self.postMessage({
    id,
    type: "ready",
    voiceId: voice.id,
    sampleRate: tts.sampleRate,
    numSpeakers: tts.numSpeakers,
    lang: tts.lang,
  });
}

function synthesize(message) {
  const { id, text, speed, speakerId, locale } = message;
  if (!state.tts || !state.voice) {
    throw new Error(t("tts.piperVoiceNotLoaded", {}, locale));
  }
  const cleanText = String(text ?? "").trim();
  if (!cleanText) {
    self.postMessage({
      id,
      type: "audio",
      samples: new Float32Array(0),
      sampleRate: state.tts.sampleRate || 22050,
    });
    return;
  }

  const phonemeVoice = state.voice.phonemeVoice || "en-us";
  let phonemeCodepoints;
  if (phonemeVoice === "ja") {
    if (!state.japanese) throw new Error(t("tts.jaPhonemizerNotLoaded", {}, locale));
    phonemeCodepoints = state.japanese.phonemize(cleanText);
  } else {
    const sentences = state.piper?.piperPhonemize?.(cleanText, phonemeVoice) || [];
    phonemeCodepoints = Array.isArray(sentences)
      ? sentences.filter((sentence) => Array.isArray(sentence) && sentence.length > 0)
      : [];
  }
  if (!Array.isArray(phonemeCodepoints) || phonemeCodepoints.length === 0) {
    self.postMessage({
      id,
      type: "audio",
      samples: new Float32Array(0),
      sampleRate: state.tts.sampleRate || 22050,
    });
    return;
  }

  const numSpeakers = Math.max(1, Number(state.tts.numSpeakers) || 1);
  const requestedSpeaker = Number.isFinite(Number(speakerId)) ? Math.floor(Number(speakerId)) : 0;
  const sid = Math.min(Math.max(requestedSpeaker, 0), numSpeakers - 1);
  const numericSpeed = Number(speed);
  const safeSpeed = Number.isFinite(numericSpeed) ? Math.min(Math.max(numericSpeed, 0.5), 2) : 1;

  const audio = state.tts.generateWithConfig("", {
    phonemeCodepoints,
    sid,
    speed: safeSpeed,
  });
  const samples =
    audio?.samples instanceof Float32Array ? audio.samples : new Float32Array(audio?.samples || []);
  const sampleRate = Number(audio?.sampleRate) || state.tts.sampleRate || 22050;
  self.postMessage({ id, type: "audio", samples, sampleRate }, [samples.buffer]);
}

self.onmessage = async (event) => {
  const message = event?.data || {};
  const { id } = message;
  try {
    if (message.type === "init") {
      await initVoice(message);
    } else if (message.type === "synthesize") {
      synthesize(message);
    } else if (message.type === "dispose") {
      if (state.tts) {
        try {
          state.tts.free?.();
        } catch {
          // ignore
        }
        state.tts = null;
        state.voice = null;
      }
      if (state.japanese) {
        state.japanese.dispose?.();
        state.japanese = null;
        state.japaneseBaseUrl = null;
      }
      self.postMessage({ id, type: "disposed" });
    } else {
      throw new Error(t("tts.unknownWorkerMessage", { type: message.type }, message.locale));
    }
  } catch (error) {
    self.postMessage({
      id,
      type: "error",
      message: error?.message || String(error),
    });
  }
};
