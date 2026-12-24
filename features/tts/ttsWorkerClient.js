/**
 * Cliente del Web Worker de síntesis Piper/sherpa-onnx. Gestiona el protocolo
 * de mensajes, peticiones pendientes y transferencia de buffers sin bloquear
 * el hilo de interfaz.
 */

import { getLocale, t } from "../../shared/i18n/index.js";

export function resolveTtsRuntimeBaseUrl(baseUrl = null) {
  const base =
    baseUrl ||
    (typeof document !== "undefined" && document.baseURI) ||
    (typeof location !== "undefined" && location.href) ||
    "http://localhost/";
  return new URL("tts-runtime/", base).href;
}

function defaultCreateWorker() {
  return new Worker(new URL("./tts.worker.js", import.meta.url), {
    type: "module",
    name: "kreader-tts",
  });
}

function toArrayBuffer(value) {
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  throw new Error(t("tts.audioTypesError"));
}

export function createTtsWorkerClient({
  createWorker = defaultCreateWorker,
  runtimeBaseUrl = resolveTtsRuntimeBaseUrl(),
} = {}) {
  let worker = null;
  let nextId = 1;
  let loadedVoiceId = null;
  let readyInfo = null;
  const pending = new Map();

  function handleMessage(event) {
    const message = event?.data || {};
    const id = message.id;
    const entry = pending.get(id);
    if (!entry) return;

    if (message.type === "progress") {
      entry.onProgress?.({
        stage: message.stage || "runtime",
        message: message.message || "",
      });
      return;
    }

    pending.delete(id);
    if (message.type === "error") {
      entry.reject(new Error(message.message || t("tts.engineUnknownError")));
      return;
    }
    entry.resolve(message);
  }

  function handleError(event) {
    const error = new Error(event?.message || t("tts.workerStoppedUnexpectedly"));
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    loadedVoiceId = null;
    readyInfo = null;
    worker = null;
  }

  function ensureWorker() {
    if (worker) return worker;
    if (typeof createWorker !== "function") {
      throw new Error(t("tts.workerUnavailable"));
    }
    const instance = createWorker();
    if (!instance || typeof instance.postMessage !== "function") {
      throw new Error(t("tts.workerCreateFailed"));
    }
    worker = instance;
    if (typeof instance.addEventListener === "function") {
      instance.addEventListener("message", handleMessage);
      instance.addEventListener("error", handleError);
    } else {
      instance.onmessage = handleMessage;
      instance.onerror = handleError;
    }
    return worker;
  }

  function call(message, { transfer = [], onProgress = null } = {}) {
    let instance;
    try {
      instance = ensureWorker();
    } catch (error) {
      return Promise.reject(error);
    }
    const id = message.id;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress });
      try {
        instance.postMessage(message, transfer);
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }

  async function initializeVoice(voice, assets, { onProgress = null, signal } = {}) {
    if (!voice?.id) throw new Error(t("tts.missingVoiceInit"));
    if (loadedVoiceId === voice.id) return readyInfo;
    if (signal?.aborted) throw new DOMException(t("tts.operationCancelled"), "AbortError");

    const model = toArrayBuffer(assets?.model);
    const tokens = toArrayBuffer(assets?.tokens);
    const id = nextId++;
    const message = {
      id,
      type: "init",
      runtimeBaseUrl,
      locale: getLocale(),
      voice: {
        id: voice.id,
        name: voice.name,
        language: voice.language,
        phonemeVoice: voice.phonemeVoice,
        inference: voice.inference,
        sampleRate: voice.sampleRate,
        numSpeakers: voice.speakers,
        defaultSpeaker: voice.defaultSpeaker,
      },
      model,
      tokens,
    };

    try {
      const response = await call(message, {
        transfer: [model, tokens],
        onProgress,
      });
      if (signal?.aborted) throw new DOMException(t("tts.operationCancelled"), "AbortError");
      loadedVoiceId = voice.id;
      readyInfo = {
        voiceId: voice.id,
        sampleRate: Number(response.sampleRate) || voice.sampleRate || 22050,
        numSpeakers: Number(response.numSpeakers) || voice.speakers || 1,
        lang: response.lang || voice.language || "",
      };
      return readyInfo;
    } catch (error) {
      loadedVoiceId = null;
      readyInfo = null;
      throw error;
    }
  }

  async function synthesize({ text, speed = 1, speakerId = 0 } = {}) {
    const id = nextId++;
    const response = await call({
      id,
      type: "synthesize",
      text: String(text ?? ""),
      speed,
      speakerId,
      locale: getLocale(),
    });
    const raw = response.samples;
    const samples =
      raw instanceof Float32Array
        ? raw
        : ArrayBuffer.isView(raw)
          ? new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
          : new Float32Array(raw || []);
    return {
      samples,
      sampleRate: Number(response.sampleRate) || readyInfo?.sampleRate || 22050,
    };
  }

  function getLoadedVoiceId() {
    return loadedVoiceId;
  }

  function getReadyInfo() {
    return readyInfo;
  }

  function terminate() {
    const instance = worker;
    worker = null;
    loadedVoiceId = null;
    readyInfo = null;
    const error = new DOMException(t("tts.engineStopped"), "AbortError");
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    if (instance) {
      try {
        if (typeof instance.removeEventListener === "function") {
          instance.removeEventListener("message", handleMessage);
          instance.removeEventListener("error", handleError);
        }
        instance.onmessage = null;
        instance.onerror = null;
        instance.terminate?.();
      } catch {
        // El worker pudo haberse cerrado ya.
      }
    }
  }

  return {
    initializeVoice,
    synthesize,
    getLoadedVoiceId,
    getReadyInfo,
    terminate,
  };
}
