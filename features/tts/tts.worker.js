/**
 * Worker de síntesis local: Piper (modelo de voz) + sherpa-onnx (inferencia
 * WASM) + piper-phonemize (fonemización). No usa espeak-ng dentro del runtime
 * nativo: los codepoints de fonemas se calculan en JS y se pasan al motor.
 */

const state = {
  runtimeKey: null,
  piperModule: null,
  piper: null,
  sherpaModule: null,
  createOfflineTts: null,
  tts: null,
  voice: null,
};

let runtimePromise = null;

function postProgress(id, stage, message) {
  self.postMessage({ id, type: "progress", stage, message });
}

async function fetchText(url) {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(`No se pudo cargar el runtime TTS (${response.status}): ${url}`);
  }
  return response.text();
}

function loadEmscriptenModule(glueSource, Module, urlForError) {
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
        new Error(`El módulo WASM se abortó: ${reason || "motivo desconocido"} (${urlForError})`),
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

async function ensureRuntime(runtimeBaseUrl) {
  if (state.runtimeKey === runtimeBaseUrl && state.piper && state.createOfflineTts) {
    return state;
  }
  if (runtimePromise && state.runtimeKey === runtimeBaseUrl) return runtimePromise;

  const base = new URL(runtimeBaseUrl || "./tts-runtime/", self.location?.href).href;
  const piperBase = new URL("piper-phonemize/", base).href;
  state.runtimeKey = base;

  runtimePromise = (async () => {
    const [sherpaGlue, sherpaApi, piperGlue, piperApi] = await Promise.all([
      fetchText(new URL("sherpa-onnx-wasm-main-tts.js", base).href),
      fetchText(new URL("sherpa-onnx-tts.js", base).href),
      fetchText(new URL("piper-phonemize-wasm-main.js", piperBase).href),
      fetchText(new URL("piper-phonemize.js", piperBase).href),
    ]);

    const sherpaModule = {
      locateFile: (file) => new URL(file, base).href,
    };
    const piperModule = {
      locateFile: (file) => new URL(file, piperBase).href,
    };

    await Promise.all([
      loadEmscriptenModule(sherpaGlue, sherpaModule, "sherpa-onnx"),
      loadEmscriptenModule(piperGlue, piperModule, "piper-phonemize"),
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
      throw new Error("No se pudo inicializar piper-phonemize (espeak-ng).");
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
        dataDir: "",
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
  const { id, voice } = message;
  if (!voice?.id) throw new Error("La petición de inicio no incluye una voz válida.");
  if (!(message.model instanceof ArrayBuffer) || message.model.byteLength === 0) {
    throw new Error("El modelo de voz está vacío o no es válido.");
  }
  if (!(message.tokens instanceof ArrayBuffer) || message.tokens.byteLength === 0) {
    throw new Error("El archivo de tokens de voz está vacío o no es válido.");
  }

  postProgress(id, "runtime", "Cargando motor Piper (WASM)…");
  await ensureRuntime(message.runtimeBaseUrl);

  postProgress(id, "voice", `Preparando la voz «${voice.name || voice.id}»…`);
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
  if (!tts) throw new Error("No se pudo crear el motor de voz Piper.");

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
  const { id, text, speed, speakerId } = message;
  if (!state.tts || !state.voice) {
    throw new Error("La voz de Piper aún no está cargada.");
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
  const sentences = state.piper?.piperPhonemize?.(cleanText, phonemeVoice) || [];
  const phonemeCodepoints = Array.isArray(sentences)
    ? sentences.filter((sentence) => Array.isArray(sentence) && sentence.length > 0)
    : [];
  if (phonemeCodepoints.length === 0) {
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
      self.postMessage({ id, type: "disposed" });
    } else {
      throw new Error(`Mensaje TTS desconocido: ${message.type}`);
    }
  } catch (error) {
    self.postMessage({
      id,
      type: "error",
      message: error?.message || String(error),
    });
  }
};
