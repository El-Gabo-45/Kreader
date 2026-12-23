import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { gzipSync } from "fflate";
import { JAPANESE_DICT_FILES } from "../../../features/tts/japanesePhonemizer.js";

const RUNTIME_BASE = "https://example.test/tts-runtime/";

function makeContentResponse(content) {
  if (typeof content === "string") {
    return { ok: true, status: 200, text: async () => content };
  }
  if (content instanceof Uint8Array) {
    const copy = content.slice();
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => copy.buffer,
      text: async () => new TextDecoder().decode(copy),
    };
  }
  return { ok: false, status: 404, text: async () => "no encontrado" };
}

function makeJapaneseFetchMap() {
  const map = makeFetchMap();
  map[`${RUNTIME_BASE}ja/frontend.js`] = `
    export class Frontend {
      constructor(bytes, lengths) {
        globalThis.__jaFrontendArgs = {
          bytes: Array.from(bytes),
          lengths: Array.from(lengths),
        };
      }
      analyze(text) {
        globalThis.__jaAnalyzeText = text;
        return JSON.stringify([[], [
          "x^x-sil+a=x",
          "x^sil-a+x=xx",
          "x^a-sil+x=xx",
        ]]);
      }
      free() {
        globalThis.__jaFrontendFreed = true;
      }
    }
    async function __wbg_init(bytes) {
      globalThis.__jaWasmBytes = Array.from(bytes);
    }
    function initSync() {}
    export { initSync, __wbg_init as default };
  `;
  map[`${RUNTIME_BASE}ja/frontend_bg.wasm`] = new Uint8Array([9, 8, 7]);
  JAPANESE_DICT_FILES.forEach((name, index) => {
    map[`${RUNTIME_BASE}ja/${name}.gz`] = new Uint8Array(
      gzipSync(Uint8Array.from({ length: index + 1 }, () => index + 1)),
    );
  });
  return map;
}

function makeFetchMap(overrides = {}) {
  return {
    [`${RUNTIME_BASE}sherpa-onnx-wasm-main-tts.js`]: `
      Module.files = {};
      Module.FS_unlink = (path) => { delete Module.files[path]; };
      Module.FS_createDataFile = (parent, name, data) => {
        Module.files[parent + name] = Array.from(data);
      };
      Module.onRuntimeInitialized();
    `,
    [`${RUNTIME_BASE}sherpa-onnx-tts.js`]: `
      let createCalls = 0;
      function createOfflineTts(module, config) {
        createCalls += 1;
        globalThis.__sherpaCreateCalls = createCalls;
        globalThis.__sherpaModule = module;
        globalThis.__sherpaConfig = config;
        const tts = {
          sampleRate: 24000,
          numSpeakers: 3,
          lang: "es",
          freed: false,
          generateWithConfig(text, options) {
            globalThis.__lastGenerate = { text, options };
            return { samples: new Float32Array([0.1, 0.2]), sampleRate: 16000 };
          },
          free() {
            this.freed = true;
            globalThis.__sherpaFreed = (globalThis.__sherpaFreed || 0) + 1;
          },
        };
        globalThis.__lastTts = tts;
        return tts;
      }
    `,
    [`${RUNTIME_BASE}piper-phonemize/piper-phonemize-wasm-main.js`]: `
      Module.onRuntimeInitialized();
    `,
    [`${RUNTIME_BASE}piper-phonemize/piper-phonemize.js`]: `
      function piperPhonemizeInitialize() {
        return 22050;
      }
      function piperPhonemize(text, voice) {
        globalThis.__lastPhonemize = { text, voice };
        if (text === "sin-fonemas") return [];
        if (text === "frase-unica") return [104, 111, 108, 97];
        return [[104, 111, 108, 97], [109, 117, 110, 100, 111]];
      }
    `,
    ...overrides,
  };
}

async function loadWorker({ fetchMap = makeFetchMap(), fetchImpl } = {}) {
  vi.resetModules();
  const messages = [];
  const postMessage = vi.fn((message, transfer) => {
    messages.push({ message, transfer });
  });
  const fetchMock = vi.fn(fetchImpl || (async (url) => makeContentResponse(fetchMap[url])));
  vi.stubGlobal("postMessage", postMessage);
  vi.stubGlobal("fetch", fetchMock);
  await import("../../../features/tts/tts.worker.js");
  expect(typeof self.onmessage).toBe("function");
  return {
    messages,
    postMessage,
    fetchMock,
    async send(data) {
      await self.onmessage({ data });
      return messages.at(-1);
    },
  };
}

function initMessage(overrides = {}) {
  return {
    id: 1,
    type: "init",
    runtimeBaseUrl: RUNTIME_BASE,
    voice: {
      id: "es-ES-davefx-medium",
      name: "David",
      language: "es-ES",
      phonemeVoice: "es",
      inference: { noiseScale: 0.5, noiseScaleW: 0.6, lengthScale: 1.2 },
      sampleRate: 22050,
      speakers: 3,
    },
    model: new Uint8Array([1, 2, 3]).buffer,
    tokens: new Uint8Array([4, 5]).buffer,
    ...overrides,
  };
}

async function initReadyWorker() {
  const worker = await loadWorker();
  const ready = await worker.send(initMessage());
  worker.messages.length = 0;
  expect(ready.message).toMatchObject({ id: 1, type: "ready" });
  return worker;
}

describe("tts.worker", () => {
  beforeEach(() => {
    delete globalThis.__sherpaCreateCalls;
    delete globalThis.__sherpaModule;
    delete globalThis.__sherpaConfig;
    delete globalThis.__sherpaFreed;
    delete globalThis.__lastTts;
    delete globalThis.__lastGenerate;
    delete globalThis.__lastPhonemize;
    delete globalThis.__jaFrontendArgs;
    delete globalThis.__jaAnalyzeText;
    delete globalThis.__jaFrontendFreed;
    delete globalThis.__jaWasmBytes;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("carga el runtime una sola vez, crea la voz y reemplaza la voz anterior", async () => {
    const worker = await loadWorker();
    const ready = await worker.send(initMessage());

    expect(worker.fetchMock).toHaveBeenCalledTimes(4);
    expect(worker.fetchMock).toHaveBeenCalledWith(`${RUNTIME_BASE}sherpa-onnx-wasm-main-tts.js`, {
      credentials: "same-origin",
    });
    expect(worker.fetchMock).toHaveBeenCalledWith(
      `${RUNTIME_BASE}piper-phonemize/piper-phonemize.js`,
      { credentials: "same-origin" },
    );
    expect(worker.messages.map((item) => item.message.type)).toEqual([
      "progress",
      "progress",
      "ready",
    ]);
    expect(worker.messages[0].message).toMatchObject({
      id: 1,
      type: "progress",
      stage: "runtime",
      message: "Cargando motor Piper (WASM)…",
    });
    expect(worker.messages[1].message).toMatchObject({
      id: 1,
      type: "progress",
      stage: "voice",
      message: "Preparando la voz «David»…",
    });
    expect(ready.message).toEqual({
      id: 1,
      type: "ready",
      voiceId: "es-ES-davefx-medium",
      sampleRate: 24000,
      numSpeakers: 3,
      lang: "es",
    });

    const config = globalThis.__sherpaConfig;
    expect(config.offlineTtsModelConfig.offlineTtsVitsModelConfig).toMatchObject({
      model: "/model.onnx",
      tokens: "/tokens.txt",
      lexicon: "",
      dataDir: "/",
      noiseScale: 0.5,
      noiseScaleW: 0.6,
      lengthScale: 1.2,
    });
    expect(config.offlineTtsModelConfig.numThreads).toBe(1);
    expect(config.offlineTtsModelConfig.provider).toBe("cpu");
    expect(config.maxNumSentences).toBe(1);
    expect(config.ruleFsts).toBe("");
    expect(globalThis.__sherpaModule.files).toEqual({
      "/model.onnx": [1, 2, 3],
      "/tokens.txt": [4, 5],
    });
    expect(globalThis.__lastTts.freed).toBe(false);

    const firstTts = globalThis.__lastTts;
    const progressStart = worker.messages.length;
    const secondReady = await worker.send(
      initMessage({
        id: 2,
        voice: {
          id: "es-MX-ald-medium",
          name: "Ald",
          phonemeVoice: "es-419",
          inference: {},
        },
        model: new Uint8Array([9, 9]).buffer,
        tokens: new Uint8Array([8]).buffer,
      }),
    );
    expect(firstTts.freed).toBe(true);
    expect(globalThis.__sherpaFreed).toBe(1);
    expect(worker.fetchMock).toHaveBeenCalledTimes(4);
    expect(worker.messages.slice(progressStart).map((item) => item.message.type)).toEqual([
      "progress",
      "progress",
      "ready",
    ]);
    expect(secondReady.message).toMatchObject({
      id: 2,
      type: "ready",
      voiceId: "es-MX-ald-medium",
    });
    expect(globalThis.__sherpaModule.files).toEqual({
      "/model.onnx": [9, 9],
      "/tokens.txt": [8],
    });
    expect(globalThis.__sherpaConfig.offlineTtsModelConfig.offlineTtsVitsModelConfig).toMatchObject(
      {
        noiseScale: 0.667,
        noiseScaleW: 0.8,
        lengthScale: 1,
      },
    );
  });

  it("sintetiza con fonemas, normaliza límites y libera el buffer transferido", async () => {
    const worker = await initReadyWorker();
    const audioMessage = await worker.send({
      id: 2,
      type: "synthesize",
      text: "Hola mundo",
      speed: 1.5,
      speakerId: 2,
    });
    expect(globalThis.__lastPhonemize).toEqual({ text: "Hola mundo", voice: "es" });
    expect(globalThis.__lastGenerate).toEqual({
      text: "",
      options: {
        phonemeCodepoints: [
          [104, 111, 108, 97],
          [109, 117, 110, 100, 111],
        ],
        sid: 2,
        speed: 1.5,
      },
    });
    expect(audioMessage.message.type).toBe("audio");
    expect(Array.from(audioMessage.message.samples)).toEqual(
      Array.from(new Float32Array([0.1, 0.2])),
    );
    expect(audioMessage.message.sampleRate).toBe(16000);
    expect(audioMessage.message.samples).toBeInstanceOf(Float32Array);
    expect(audioMessage.transfer).toHaveLength(1);
    expect(audioMessage.transfer[0]).toBe(audioMessage.message.samples.buffer);

    await worker.send({
      id: 3,
      type: "synthesize",
      text: "Límites",
      speed: 99,
      speakerId: -4,
    });
    expect(globalThis.__lastGenerate.options).toMatchObject({ sid: 0, speed: 2 });

    await worker.send({
      id: 4,
      type: "synthesize",
      text: "Límites bajos",
      speed: 0.01,
      speakerId: 99,
    });
    expect(globalThis.__lastGenerate.options).toMatchObject({ sid: 2, speed: 0.5 });

    await worker.send({
      id: 5,
      type: "synthesize",
      text: "Velocidad inválida",
      speed: "no-numero",
      speakerId: "x",
    });
    expect(globalThis.__lastGenerate.options).toMatchObject({ sid: 0, speed: 1 });

    globalThis.__lastGenerate = null;
    const emptyText = await worker.send({ id: 6, type: "synthesize", text: "   " });
    expect(emptyText.message).toMatchObject({ id: 6, type: "audio", sampleRate: 24000 });
    expect(emptyText.message.samples.length).toBe(0);
    expect(globalThis.__lastGenerate).toBeNull();

    const noPhonemes = await worker.send({
      id: 7,
      type: "synthesize",
      text: "sin-fonemas",
      speed: 1,
    });
    expect(noPhonemes.message).toMatchObject({ id: 7, type: "audio", sampleRate: 24000 });
    expect(noPhonemes.message.samples.length).toBe(0);

    const flatPhonemes = await worker.send({
      id: 8,
      type: "synthesize",
      text: "frase-unica",
    });
    expect(flatPhonemes.message.samples.length).toBe(0);
    expect(globalThis.__lastGenerate).toBeNull();
  });

  it("acepta texto vacío o nulo y muestra error si la voz no está cargada", async () => {
    const worker = await loadWorker();
    const notLoaded = await worker.send({
      id: 1,
      type: "synthesize",
      text: "Hola",
    });
    expect(notLoaded.message).toEqual({
      id: 1,
      type: "error",
      message: "La voz de Piper aún no está cargada.",
    });

    await worker.send(initMessage());
    worker.messages.length = 0;
    const empty = await worker.send({ id: 2, type: "synthesize", text: null });
    expect(empty.message).toMatchObject({ id: 2, type: "audio" });
    expect(empty.message.samples.length).toBe(0);
  });

  it("valida los datos de inicio y devuelve errores legibles", async () => {
    const worker = await loadWorker();
    const cases = [
      [{ ...initMessage(), voice: null }, /voz válida/],
      [{ ...initMessage(), model: new ArrayBuffer(0) }, /modelo de voz/],
      [{ ...initMessage(), tokens: new Uint8Array([1]).buffer.slice(0, 0) }, /tokens de voz/],
    ];
    let id = 10;
    for (const [payload, pattern] of cases) {
      const response = await worker.send({ ...payload, id });
      expect(response.message.type).toBe("error");
      expect(response.message.id).toBe(id);
      expect(response.message.message).toMatch(pattern);
      id += 1;
    }
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it("libera la voz con dispose, informa del estado y rechaza mensajes desconocidos", async () => {
    const worker = await initReadyWorker();
    const tts = globalThis.__lastTts;
    const disposed = await worker.send({ id: 10, type: "dispose" });
    expect(disposed.message).toEqual({ id: 10, type: "disposed" });
    expect(tts.freed).toBe(true);
    expect(globalThis.__sherpaFreed).toBe(1);

    const disposedAgain = await worker.send({ id: 11, type: "dispose" });
    expect(disposedAgain.message).toEqual({ id: 11, type: "disposed" });
    expect(globalThis.__sherpaFreed).toBe(1);

    const afterDispose = await worker.send({ id: 12, type: "synthesize", text: "Hola" });
    expect(afterDispose.message).toMatchObject({
      id: 12,
      type: "error",
      message: "La voz de Piper aún no está cargada.",
    });

    const unknown = await worker.send({ id: 13, type: "desconocido" });
    expect(unknown.message).toMatchObject({
      id: 13,
      type: "error",
      message: "Mensaje TTS desconocido: desconocido",
    });
  });

  it("carga el fonemizador japonés bajo demanda y sintetiza con sus codepoints", async () => {
    const worker = await loadWorker({ fetchMap: makeJapaneseFetchMap() });
    const ready = await worker.send(
      initMessage({
        id: 7,
        voice: {
          id: "ja-JP-kokoro-medium",
          name: "Kokoro",
          language: "ja-JP",
          phonemeVoice: "ja",
          inference: { noiseScale: 0.5, noiseScaleW: 0.333, lengthScale: 1 },
        },
        model: new Uint8Array([7, 7]).buffer,
        tokens: new Uint8Array([1, 32, 48]).buffer,
      }),
    );

    expect(ready.message).toMatchObject({
      id: 7,
      type: "ready",
      voiceId: "ja-JP-kokoro-medium",
    });
    expect(worker.fetchMock).toHaveBeenCalledTimes(4 + 2 + JAPANESE_DICT_FILES.length);
    expect(worker.messages.map((item) => item.message.type)).toEqual([
      "progress",
      "progress",
      "progress",
      "progress",
      "progress",
      "ready",
    ]);
    expect(worker.messages.slice(0, 5).map((item) => item.message.stage)).toEqual([
      "runtime",
      "phonemizer",
      "phonemizer",
      "phonemizer",
      "voice",
    ]);
    expect(worker.messages[2].message.message).toContain("WASM");
    expect(worker.messages[3].message.message).toContain("diccionario");
    expect(globalThis.__jaWasmBytes).toEqual([9, 8, 7]);
    expect(globalThis.__jaFrontendArgs.lengths).toEqual(
      JAPANESE_DICT_FILES.map((_, index) => index + 1),
    );
    expect(globalThis.__jaFrontendArgs.bytes).toHaveLength(36);
    expect(globalThis.__lastPhonemize).toBeUndefined();

    const fetchedBefore = worker.fetchMock.mock.calls.length;
    const secondReady = await worker.send(
      initMessage({
        id: 8,
        voice: {
          id: "ja-JP-hi_fi_captain-medium",
          name: "Hi Fi Captain",
          language: "ja-JP",
          phonemeVoice: "ja",
          inference: {},
        },
        model: new Uint8Array([6, 6]).buffer,
        tokens: new Uint8Array([1, 32, 49]).buffer,
      }),
    );
    expect(secondReady.message).toMatchObject({ id: 8, type: "ready" });
    expect(worker.fetchMock).toHaveBeenCalledTimes(fetchedBefore);

    const audio = await worker.send({
      id: 9,
      type: "synthesize",
      text: "テスト",
      speed: 1.2,
      speakerId: 0,
    });
    expect(globalThis.__jaAnalyzeText).toBe("テスト");
    expect(globalThis.__lastGenerate).toEqual({
      text: "",
      options: {
        phonemeCodepoints: [[97, 46]],
        sid: 0,
        speed: 1.2,
      },
    });
    expect(audio.message.type).toBe("audio");
    expect(audio.message.samples.length).toBe(2);

    const disposed = await worker.send({ id: 10, type: "dispose" });
    expect(disposed.message).toEqual({ id: 10, type: "disposed" });
    expect(globalThis.__jaFrontendFreed).toBe(true);
  });

  it("tolera errores de fetch y del módulo, y permite reintentar la carga", async () => {
    const fetchMap = makeFetchMap();
    let failFirst = true;
    const worker = await loadWorker({
      fetchMap,
      fetchImpl: async (url) => {
        if (failFirst) {
          failFirst = false;
          throw new Error("red caída");
        }
        const content = fetchMap[url];
        return content
          ? { ok: true, status: 200, text: async () => content }
          : { ok: false, status: 404, text: async () => "" };
      },
    });
    const failed = await worker.send(initMessage());
    expect(failed.message.type).toBe("error");
    expect(failed.message.message).toContain("red caída");

    const ready = await worker.send(initMessage({ id: 2 }));
    expect(ready.message.type).toBe("ready");
    expect(ready.message.id).toBe(2);
    expect(worker.fetchMock).toHaveBeenCalledTimes(8);
  });

  it("rechaza HTML del servidor al cargar el runtime y permite reintentar", async () => {
    let returnHtml = true;
    const fetchMap = makeFetchMap();
    const worker = await loadWorker({
      fetchMap,
      fetchImpl: async (url) => {
        if (returnHtml && url.endsWith("sherpa-onnx-wasm-main-tts.js")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => "text/html" },
            text: async () => "<!doctype html><html><body>fallback</body></html>",
          };
        }
        return makeContentResponse(fetchMap[url]);
      },
    });
    const failed = await worker.send(initMessage());
    expect(failed.message.type).toBe("error");
    expect(failed.message.message).toContain("devolvió HTML");
    expect(failed.message.message).not.toContain("Unexpected token");

    returnHtml = false;
    const ready = await worker.send(initMessage({ id: 2 }));
    expect(ready.message).toMatchObject({ id: 2, type: "ready" });
  });

  it("informa de HTML en los assets japoneses y permite reintentar la carga", async () => {
    const fetchMap = makeJapaneseFetchMap();
    let returnHtml = true;
    const worker = await loadWorker({
      fetchMap,
      fetchImpl: async (url) => {
        if (returnHtml && url === `${RUNTIME_BASE}ja/frontend.js`) {
          return {
            ok: true,
            status: 200,
            text: async () => "<!doctype html><html><body>fallback</body></html>",
          };
        }
        return makeContentResponse(fetchMap[url]);
      },
    });
    const japaneseVoice = {
      id: "ja-JP-kokoro-medium",
      name: "Kokoro",
      language: "ja-JP",
      phonemeVoice: "ja",
      inference: {},
    };
    const failed = await worker.send(initMessage({ id: 20, voice: japaneseVoice }));
    expect(failed.message.type).toBe("error");
    expect(failed.message.message).toContain("devolvió HTML");
    expect(failed.message.message).not.toContain("Unexpected token");

    returnHtml = false;
    const ready = await worker.send(initMessage({ id: 21, voice: japaneseVoice }));
    expect(ready.message).toMatchObject({ id: 21, type: "ready" });
  });

  it("informa de errores HTTP al cargar el runtime y de módulos que abortan", async () => {
    const worker = await loadWorker({
      fetchMap: makeFetchMap({
        [`${RUNTIME_BASE}sherpa-onnx-wasm-main-tts.js`]: "",
      }),
      fetchImpl: async (url) => {
        if (url.endsWith("sherpa-onnx-wasm-main-tts.js")) {
          return { ok: false, status: 500, text: async () => "" };
        }
        return { ok: true, status: 200, text: async () => "Module.onRuntimeInitialized();" };
      },
    });
    const httpError = await worker.send(initMessage());
    expect(httpError.message.type).toBe("error");
    expect(httpError.message.message).toContain("No se pudo cargar el runtime TTS (500)");

    const fetchMap = makeFetchMap({
      [`${RUNTIME_BASE}sherpa-onnx-wasm-main-tts.js`]: `Module.onAbort("sin memoria");`,
      [`${RUNTIME_BASE}piper-phonemize/piper-phonemize.js`]: `
        function piperPhonemizeInitialize() { return -1; }
        function piperPhonemize() { return []; }
      `,
    });
    const abortWorker = await loadWorker({ fetchMap });
    const aborted = await abortWorker.send(initMessage());
    expect(aborted.message.type).toBe("error");
    expect(aborted.message.message).toContain("El módulo WASM se abortó: sin memoria");

    const initFailureMap = makeFetchMap({
      [`${RUNTIME_BASE}piper-phonemize/piper-phonemize.js`]: `
        function piperPhonemizeInitialize() { return -1; }
        function piperPhonemize() { return []; }
      `,
    });
    const piperFailWorker = await loadWorker({ fetchMap: initFailureMap });
    const piperFailed = await piperFailWorker.send(initMessage());
    expect(piperFailed.message.type).toBe("error");
    expect(piperFailed.message.message).toContain("piper-phonemize");
  });
});
