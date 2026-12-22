import { describe, it, expect, beforeEach, vi } from "vite-plus/test";
import {
  createTtsWorkerClient,
  resolveTtsRuntimeBaseUrl,
} from "../../../features/tts/ttsWorkerClient.js";

class MockWorker {
  constructor() {
    this.listeners = new Map();
    this.posted = [];
    this.terminated = false;
    this.respond = null;
    MockWorker.last = this;
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }
  removeEventListener(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }
  dispatch(type, event) {
    for (const handler of this.listeners.get(type) || []) handler(event);
  }
  postMessage(message, transfer) {
    this.posted.push({ message, transfer });
    queueMicrotask(() => this.respond?.(message, transfer, this));
  }
  terminate() {
    this.terminated = true;
  }
}

function makeClient(options = {}) {
  return createTtsWorkerClient({
    createWorker: () => new MockWorker(),
    runtimeBaseUrl: "https://example.test/tts-runtime/",
    ...options,
  });
}

const SAMPLE_VOICE = {
  id: "es-ES-davefx-medium",
  name: "David",
  language: "es-ES",
  phonemeVoice: "es",
  inference: { noiseScale: 0.667 },
  sampleRate: 22050,
  speakers: 2,
};

describe("ttsWorkerClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("resuelve la URL base del runtime", () => {
    expect(resolveTtsRuntimeBaseUrl("https://example.test/Kreader/index.html")).toBe(
      "https://example.test/Kreader/tts-runtime/",
    );
  });

  it("inicializa una voz, reenvía progreso y evita repetir la misma voz", async () => {
    let worker;
    const client = createTtsWorkerClient({
      createWorker: () => {
        worker = new MockWorker();
        worker.respond = (message, _transfer, instance) => {
          if (message.type === "init") {
            instance.dispatch("message", {
              data: { id: message.id, type: "progress", stage: "runtime", message: "Cargando" },
            });
            instance.dispatch("message", {
              data: {
                id: message.id,
                type: "ready",
                sampleRate: 22050,
                numSpeakers: 2,
                lang: "es",
              },
            });
          }
        };
        return worker;
      },
      runtimeBaseUrl: "https://example.test/tts-runtime/",
    });
    const progress = [];
    const model = new ArrayBuffer(8);
    const tokens = new ArrayBuffer(4);
    const info = await client.initializeVoice(
      SAMPLE_VOICE,
      { model, tokens },
      { onProgress: (item) => progress.push(item) },
    );

    expect(worker.posted).toHaveLength(1);
    const sent = worker.posted[0];
    expect(sent.message).toMatchObject({
      type: "init",
      runtimeBaseUrl: "https://example.test/tts-runtime/",
      voice: {
        id: SAMPLE_VOICE.id,
        name: "David",
        language: "es-ES",
        phonemeVoice: "es",
        inference: { noiseScale: 0.667 },
      },
      model,
      tokens,
    });
    expect(sent.transfer).toEqual([sent.message.model, sent.message.tokens]);
    expect(progress).toEqual([{ stage: "runtime", message: "Cargando" }]);
    expect(info).toEqual({
      voiceId: SAMPLE_VOICE.id,
      sampleRate: 22050,
      numSpeakers: 2,
      lang: "es",
    });
    expect(client.getLoadedVoiceId()).toBe(SAMPLE_VOICE.id);
    expect(client.getReadyInfo()).toEqual(info);

    const repeated = await client.initializeVoice(SAMPLE_VOICE, {
      model: new ArrayBuffer(2),
      tokens: new ArrayBuffer(2),
    });
    expect(repeated).toEqual(info);
    expect(worker.posted).toHaveLength(1);
  });

  it("sintetiza audio, convierte muestras y propaga errores", async () => {
    let worker;
    const client = createTtsWorkerClient({
      createWorker: () => {
        worker = new MockWorker();
        worker.respond = (message, transfer, instance) => {
          if (message.type === "init") {
            instance.dispatch("message", {
              data: { id: message.id, type: "ready", sampleRate: 22050, numSpeakers: 2 },
            });
          } else if (message.type === "synthesize") {
            if (message.text === "falla") {
              instance.dispatch("message", {
                data: { id: message.id, type: "error", message: "fallo de síntesis" },
              });
              return;
            }
            expect(transfer).toEqual([]);
            const samples = new Float32Array([0.25, -0.25]);
            instance.dispatch("message", {
              data: { id: message.id, type: "audio", samples, sampleRate: 16000 },
            });
          }
        };
        return worker;
      },
    });
    await client.initializeVoice(SAMPLE_VOICE, {
      model: new ArrayBuffer(4),
      tokens: new ArrayBuffer(4),
    });
    const audio = await client.synthesize({ text: "hola", speed: 1.2, speakerId: 1 });
    expect(Array.from(audio.samples)).toEqual([0.25, -0.25]);
    expect(audio.sampleRate).toBe(16000);
    expect(worker.posted.at(-1).message).toMatchObject({
      type: "synthesize",
      text: "hola",
      speed: 1.2,
      speakerId: 1,
    });

    await expect(client.synthesize({ text: "falla" })).rejects.toThrow("fallo de síntesis");

    const fallbackClient = createTtsWorkerClient({
      createWorker: () => {
        const fallbackWorker = new MockWorker();
        fallbackWorker.respond = (message, _transfer, instance) => {
          instance.dispatch("message", {
            data: { id: message.id, type: "audio", samples: [0.5, -0.5], sampleRate: 22050 },
          });
        };
        return fallbackWorker;
      },
    });
    const fallbackAudio = await fallbackClient.synthesize({ text: "hola" });
    expect(Array.from(fallbackAudio.samples)).toEqual([0.5, -0.5]);
    expect(fallbackAudio.sampleRate).toBe(22050);
  });

  it("rechaza tipos de archivo no válidos y estados ya cancelados", async () => {
    const client = makeClient();
    await expect(
      client.initializeVoice({ id: "voz" }, { model: [1, 2], tokens: new ArrayBuffer(1) }),
    ).rejects.toThrow(/ArrayBuffer/);
    await expect(client.initializeVoice({}, {})).rejects.toThrow(/voz/);
    const abortController = new AbortController();
    abortController.abort();
    await expect(
      client.initializeVoice(
        { id: "voz" },
        { model: new ArrayBuffer(2), tokens: new ArrayBuffer(2) },
        { signal: abortController.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("acepta vistas tipadas al inicializar y al sintetizar", async () => {
    const worker = new MockWorker();
    const client = createTtsWorkerClient({
      createWorker: () => {
        worker.respond = (message, _transfer, instance) => {
          if (message.type === "init") {
            instance.dispatch("message", {
              data: { id: message.id, type: "ready", sampleRate: 22050, numSpeakers: 1 },
            });
          } else if (message.type === "synthesize") {
            const view = new Uint8Array(new Float32Array([0.75]).buffer);
            instance.dispatch("message", {
              data: { id: message.id, type: "audio", samples: view, sampleRate: 22050 },
            });
          }
        };
        return worker;
      },
    });
    const model = new Uint8Array([1, 2, 3, 4]);
    const tokens = new Uint8Array([5, 6]);
    await client.initializeVoice({ id: "voz" }, { model, tokens });
    expect(worker.posted[0].message.model).toBeInstanceOf(ArrayBuffer);
    expect(worker.posted[0].message.model.byteLength).toBe(4);
    expect(worker.posted[0].message.tokens.byteLength).toBe(2);
    const audio = await client.synthesize({ text: "hola" });
    expect(Array.from(audio.samples)).toEqual([0.75]);
  });

  it("gestiona errores del worker, terminación y falta de Worker", async () => {
    let worker;
    const client = createTtsWorkerClient({
      createWorker: () => {
        worker = new MockWorker();
        return worker;
      },
    });
    const pending = client.synthesize({ text: "hola" });
    worker.dispatch("error", { message: "worker caído" });
    await expect(pending).rejects.toThrow("worker caído");
    expect(client.getLoadedVoiceId()).toBeNull();
    expect(client.getReadyInfo()).toBeNull();

    const client2 = makeClient();
    const pending2 = client2.synthesize({ text: "hola" });
    const created = MockWorker.last;
    client2.terminate();
    await expect(pending2).rejects.toMatchObject({ name: "AbortError" });
    expect(created.terminated).toBe(true);
    expect(created.listeners.get("message")?.size ?? 0).toBe(0);

    const client3 = createTtsWorkerClient({
      createWorker: () => {
        const w = new MockWorker();
        w.postMessage = () => {
          throw new Error("postMessage falló");
        };
        return w;
      },
    });
    await expect(client3.synthesize({ text: "hola" })).rejects.toThrow("postMessage falló");

    const invalidWorker = createTtsWorkerClient({ createWorker: () => ({}) });
    await expect(invalidWorker.synthesize({ text: "hola" })).rejects.toThrow(/worker/i);

    const unsupported = createTtsWorkerClient({ createWorker: null });
    await expect(unsupported.synthesize({ text: "hola" })).rejects.toThrow(/Worker/);
  });

  it("usa onmessage/onerror cuando el worker no implementa addEventListener", async () => {
    let instance;
    const client = createTtsWorkerClient({
      createWorker: () => {
        instance = {
          postMessage(message) {
            queueMicrotask(() =>
              instance.onmessage?.({
                data: { id: message.id, type: "audio", samples: [1], sampleRate: 8000 },
              }),
            );
          },
          terminate() {},
        };
        return instance;
      },
      runtimeBaseUrl: "https://example.test/tts-runtime/",
    });
    const audio = await client.synthesize({ text: "hola" });
    expect(Array.from(audio.samples)).toEqual([1]);
    expect(audio.sampleRate).toBe(8000);
    const pending = client.synthesize({ text: "otra" });
    instance.onmessage = null;
    const another = client.synthesize({ text: "tercera" });
    client.terminate();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await expect(another).rejects.toMatchObject({ name: "AbortError" });
    expect(instance.onmessage).toBeNull();
    expect(instance.onerror).toBeNull();
  });

  it("rechaza la inicialización si se cancela durante la respuesta", async () => {
    const controller = new AbortController();
    const client = createTtsWorkerClient({
      createWorker: () => {
        const worker = new MockWorker();
        worker.respond = (message, _transfer, instance) => {
          controller.abort();
          instance.dispatch("message", {
            data: { id: message.id, type: "ready", sampleRate: 22050, numSpeakers: 1 },
          });
        };
        return worker;
      },
    });
    await expect(
      client.initializeVoice(
        { id: "voz" },
        { model: new ArrayBuffer(2), tokens: new ArrayBuffer(2) },
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(client.getLoadedVoiceId()).toBeNull();
  });
});
