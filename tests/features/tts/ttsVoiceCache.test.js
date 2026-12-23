import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  TTS_VOICE_CACHE_NAME,
  createTtsVoiceCache,
  resolveVoiceAssetUrls,
} from "../../../features/tts/ttsVoiceCache.js";
import { TTS_CATALOG } from "../../../features/tts/ttsCatalog.js";

const voice = TTS_CATALOG[0];
const BASE = "https://example.test/Kreader/";

class MemoryCacheStorage {
  constructor() {
    this.name = null;
    this.entries = new Map();
    this.openCalls = 0;
  }
  async open(name) {
    this.openCalls += 1;
    this.name = name;
    return this;
  }
  async match(key) {
    const entry = this.entries.get(String(key));
    if (!entry) return undefined;
    return new Response(entry.body.slice(0), {
      status: 200,
      headers: entry.headers,
    });
  }
  async put(key, response) {
    const body = await response.arrayBuffer();
    this.entries.set(String(key), {
      body,
      headers: Object.fromEntries(response.headers.entries()),
    });
  }
  async delete(key) {
    return this.entries.delete(String(key));
  }
}

function makeFetchResponse(chunks, { total = null, status = 200 } = {}) {
  let index = 0;
  const headers = {
    get: (name) =>
      String(name).toLowerCase() === "content-length" && total != null ? String(total) : null,
  };
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    body: {
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) return { done: true };
          const value = chunks[index];
          index += 1;
          return { done: false, value };
        },
      }),
    },
    arrayBuffer: async () => new Uint8Array(chunks.flatMap((chunk) => [...chunk])).buffer,
  };
}

describe("ttsVoiceCache", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resuelve las URLs de modelo y tokens respecto a la base", () => {
    expect(resolveVoiceAssetUrls(voice, BASE)).toEqual([
      {
        asset: "model",
        url: "https://example.test/Kreader/tts-models/es-ES-davefx-medium/model.onnx",
        contentType: "application/octet-stream",
      },
      {
        asset: "tokens",
        url: "https://example.test/Kreader/tts-models/es-ES-davefx-medium/tokens.txt",
        contentType: "text/plain; charset=utf-8",
      },
    ]);
    expect(() => resolveVoiceAssetUrls({}, BASE)).toThrow();
  });

  it("descarga con progreso, guarda en Cache Storage y reutiliza la caché", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith(".onnx")) {
        return makeFetchResponse([new Uint8Array([1, 2]), new Uint8Array([3, 4])], {
          total: 4,
        });
      }
      return makeFetchResponse([new Uint8Array([116, 111, 107])], { total: 3 });
    });
    const voiceCache = createTtsVoiceCache({
      fetchImpl,
      cacheStorage,
      baseUrl: BASE,
    });

    expect(await voiceCache.has(voice)).toBe(false);
    const progress = [];
    const loaded = await voiceCache.load(voice, {
      onProgress: (item) => progress.push(item),
    });
    expect(new Uint8Array(loaded.model)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(new Uint8Array(loaded.tokens)).toEqual(new Uint8Array([116, 111, 107]));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toContain("model.onnx");
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({
      credentials: "same-origin",
      cache: "no-store",
    });
    expect(cacheStorage.name).toBe(TTS_VOICE_CACHE_NAME);
    expect(progress.filter((item) => item.asset === "model").map((item) => item.percent)).toEqual([
      50, 100,
    ]);
    expect(progress.at(-1)).toMatchObject({ asset: "tokens", percent: 100 });
    expect(await voiceCache.has(voice)).toBe(true);

    const cachedProgress = [];
    const loadedAgain = await voiceCache.load(voice, {
      onProgress: (item) => cachedProgress.push(item),
    });
    expect(new Uint8Array(loadedAgain.model)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cachedProgress.every((item) => item.fromCache === true)).toBe(true);
    expect(await voiceCache.delete(voice)).toBe(true);
    expect(await voiceCache.has(voice)).toBe(false);
  });

  it("usa memoria como respaldo si Cache Storage no está disponible o falla", async () => {
    const cacheStorage = {
      open: vi.fn(async () => {
        throw new Error("sin permisos");
      }),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => makeFetchResponse([new Uint8Array([9, 8])], { total: 2 }));
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });
    await voiceCache.load(voice);
    expect(await voiceCache.has(voice)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await voiceCache.load(voice);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalled();
    await voiceCache.delete(voice);
    expect(await voiceCache.has(voice)).toBe(false);

    const noCache = createTtsVoiceCache({ fetchImpl, cacheStorage: null, baseUrl: BASE });
    await noCache.load(voice);
    expect(await noCache.has(voice)).toBe(true);
    expect(noCache.resolveAssets(voice)[0].url).toContain("model.onnx");
  });

  it("maneja respuestas sin stream y errores HTTP o de red", async () => {
    const cacheStorage = new MemoryCacheStorage();
    let fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: null,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }));
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });
    const progress = [];
    const loaded = await voiceCache.load(voice, { onProgress: (p) => progress.push(p) });
    expect(loaded.model.byteLength).toBe(3);
    expect(progress[0]).toMatchObject({ percent: 100 });

    const failingCache = createTtsVoiceCache({
      fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null } }),
      cacheStorage: new MemoryCacheStorage(),
      baseUrl: BASE,
    });
    await expect(failingCache.load(voice)).rejects.toThrow(/404/);

    const networkCache = createTtsVoiceCache({
      fetchImpl: async () => {
        throw new Error("sin red");
      },
      cacheStorage: new MemoryCacheStorage(),
      baseUrl: BASE,
    });
    await expect(networkCache.load(voice)).rejects.toThrow(/sin red/);

    const noFetch = createTtsVoiceCache({ fetchImpl: null, cacheStorage: null, baseUrl: BASE });
    await expect(noFetch.load(voice)).rejects.toThrow(/fetch/);
  });

  it("respeta la señal de cancelación antes y durante la descarga", async () => {
    const cacheStorage = new MemoryCacheStorage();
    let release;
    const waiting = new Promise((resolve) => {
      release = resolve;
    });
    const fetchImpl = vi.fn(async (url, options) => {
      await waiting;
      if (options.signal?.aborted) {
        throw new DOMException("abortado", "AbortError");
      }
      return makeFetchResponse([new Uint8Array([1])], { total: 1 });
    });
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });

    const preAborted = new AbortController();
    preAborted.abort();
    expect(await voiceCache.has(voice, { signal: preAborted.signal })).toBe(false);
    await expect(voiceCache.load(voice, { signal: preAborted.signal })).rejects.toMatchObject({
      name: "AbortError",
    });

    const controller = new AbortController();
    const loading = voiceCache.load(voice, { signal: controller.signal });
    controller.abort();
    release();
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rechaza respuestas HTML de los assets y no las guarda en la caché", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: {
        get: (name) => (name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null),
      },
      body: null,
      arrayBuffer: async () => new TextEncoder().encode("<!doctype html><html></html>").buffer,
    }));
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });
    await expect(voiceCache.load(voice)).rejects.toThrow(/devolvió HTML/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await voiceCache.has(voice)).toBe(false);

    const bodyOnlyCache = createTtsVoiceCache({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        body: null,
        arrayBuffer: async () => new TextEncoder().encode("<!DOCTYPE html><html></html>").buffer,
      }),
      cacheStorage: new MemoryCacheStorage(),
      baseUrl: BASE,
    });
    await expect(bodyOnlyCache.load(voice)).rejects.toThrow(/devolvió HTML/);
  });

  it("descarta entradas HTML envenenadas en la caché y vuelve a descargar la voz", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const assets = resolveVoiceAssetUrls(voice, BASE);
    const cache = await cacheStorage.open(TTS_VOICE_CACHE_NAME);
    await cache.put(
      assets[0].url,
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const fetchImpl = vi.fn(async () =>
      makeFetchResponse([new Uint8Array([1, 2, 3])], { total: 3 }),
    );
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });
    const loaded = await voiceCache.load(voice);
    expect(new Uint8Array(loaded.model)).toEqual(new Uint8Array([1, 2, 3]));
    expect(new Uint8Array(loaded.tokens)).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("acepta vistas tipadas pequeñas al transferir modelos", async () => {
    const cacheStorage = new MemoryCacheStorage();
    const voiceCache = createTtsVoiceCache({
      fetchImpl: async () => makeFetchResponse([new Uint8Array([7, 6, 5, 4])], { total: 4 }),
      cacheStorage,
      baseUrl: BASE,
    });
    const result = await voiceCache.load({
      ...voice,
      modelPath: "tts-models/test/model.onnx",
      tokensPath: "tts-models/test/tokens.txt",
    });
    expect(result.model).toBeInstanceOf(ArrayBuffer);
    expect(result.tokens).toBeInstanceOf(ArrayBuffer);
  });

  it("tolera errores de match y put en Cache Storage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cacheStorage = {
      open: async () => ({
        match: async () => {
          throw new Error("match falla");
        },
        put: async () => {
          throw new Error("put falla");
        },
        delete: async () => {
          throw new Error("delete falla");
        },
      }),
    };
    const fetchImpl = async () => makeFetchResponse([new Uint8Array([1, 2])], { total: 2 });
    const voiceCache = createTtsVoiceCache({ fetchImpl, cacheStorage, baseUrl: BASE });
    await voiceCache.load(voice);
    expect(await voiceCache.has(voice)).toBe(true);
    await expect(voiceCache.delete(voice)).resolves.toBe(true);
    expect(await voiceCache.has(voice)).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
