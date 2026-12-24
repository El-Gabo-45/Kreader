/**
 * Caché de voces Piper: descarga bajo demanda los archivos de la voz elegida
 * (modelo ONNX y tokens) y los guarda en Cache Storage para reutilizarlos sin
 * conexión. Si Cache API no está disponible usa un almacén en memoria.
 */

import { t } from "../../shared/i18n/index.js";

export const TTS_VOICE_CACHE_NAME = "kreader-tts-voices-v1";

const HTML_PREFIX_RE = /^\s*<(?:!doctype\s+html|html[\s>])/i;

function isHtmlResponse(response) {
  const contentType = String(response?.headers?.get?.("content-type") || "").toLowerCase();
  return contentType.includes("text/html");
}

function isHtmlBuffer(buffer) {
  if (!buffer || buffer.byteLength === 0) return false;
  const prefix = new TextDecoder("utf-8").decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 512)),
  );
  return HTML_PREFIX_RE.test(prefix);
}

function missingVoiceAssetMessage(asset, voice) {
  return t("tts.assetHtmlError", { asset: asset.asset, name: voice.name });
}

function defaultBaseUrl() {
  if (typeof document !== "undefined" && document.baseURI) return document.baseURI;
  if (typeof location !== "undefined" && location.href) return location.href;
  return "http://localhost/";
}

export function resolveVoiceAssetUrls(voice, baseUrl = defaultBaseUrl()) {
  if (!voice?.modelPath || !voice?.tokensPath) {
    throw new Error(t("tts.voicePathsMissing"));
  }
  return [
    {
      asset: "model",
      url: new URL(voice.modelPath, baseUrl).href,
      contentType: "application/octet-stream",
    },
    {
      asset: "tokens",
      url: new URL(voice.tokensPath, baseUrl).href,
      contentType: "text/plain; charset=utf-8",
    },
  ];
}

function toArrayBuffer(value) {
  if (value instanceof ArrayBuffer) return value.slice(0);
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  return new ArrayBuffer(0);
}

async function readResponseWithProgress(response, { onProgress, signal } = {}) {
  const total = Number(response.headers?.get?.("content-length")) || 0;
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    const buffer = await response.arrayBuffer();
    onProgress?.({ loaded: buffer.byteLength, total: total || buffer.byteLength, percent: 100 });
    return buffer;
  }

  const reader = body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    if (signal?.aborted) throw new DOMException(t("tts.downloadCancelled"), "AbortError");
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
    chunks.push(chunk);
    loaded += chunk.byteLength;
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
    onProgress?.({ loaded, total, percent });
  }
  const output = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (!total) onProgress?.({ loaded, total: loaded, percent: 100 });
  return output.buffer;
}

export function createTtsVoiceCache({
  fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null,
  cacheStorage = typeof caches !== "undefined" ? caches : null,
  cacheName = TTS_VOICE_CACHE_NAME,
  baseUrl = defaultBaseUrl(),
} = {}) {
  const memory = new Map();
  let cachePromise = null;
  let cacheUnavailable = !cacheStorage;

  async function getCache() {
    if (cacheUnavailable || !cacheStorage?.open) return null;
    if (!cachePromise) {
      cachePromise = Promise.resolve()
        .then(() => cacheStorage.open(cacheName))
        .catch((error) => {
          cacheUnavailable = true;
          cachePromise = null;
          console.warn(t("tts.cacheStorageUnavailable"), error);
          return null;
        });
    }
    return cachePromise;
  }

  async function deleteCachedAsset(url) {
    memory.delete(url);
    const cache = await getCache();
    if (cache) {
      try {
        await cache.delete(url);
      } catch (error) {
        console.warn(t("tts.cacheDeleteFailed"), error);
      }
    }
  }

  async function readCached(url) {
    const cache = await getCache();
    if (cache) {
      try {
        const response = await cache.match(url);
        if (response) {
          const buffer = await response.arrayBuffer();
          if (!isHtmlBuffer(buffer)) return buffer;
          await deleteCachedAsset(url);
        }
      } catch (error) {
        console.warn(t("tts.cacheReadFailed"), error);
      }
    }
    if (memory.has(url)) {
      const buffer = toArrayBuffer(memory.get(url));
      if (!isHtmlBuffer(buffer)) return buffer;
      memory.delete(url);
    }
    return null;
  }

  async function storeCached(asset, buffer) {
    const copy = toArrayBuffer(buffer);
    const cache = await getCache();
    if (cache) {
      try {
        const response = new Response(copy.slice(0), {
          status: 200,
          headers: {
            "content-type": asset.contentType,
            "content-length": String(copy.byteLength),
          },
        });
        await cache.put(asset.url, response);
        return true;
      } catch (error) {
        console.warn(t("tts.cacheSaveFailed"), error);
      }
    }
    memory.set(asset.url, copy);
    return false;
  }

  async function hasAsset(asset) {
    const cache = await getCache();
    if (cache) {
      try {
        if (await cache.match(asset.url)) return true;
      } catch {
        // Se continúa con el almacén en memoria.
      }
    }
    return memory.has(asset.url);
  }

  async function hasVoice(voice, { signal } = {}) {
    if (signal?.aborted) return false;
    const assets = resolveVoiceAssetUrls(voice, baseUrl);
    for (const asset of assets) {
      if (!(await hasAsset(asset))) return false;
    }
    return true;
  }

  async function loadVoice(voice, { onProgress, signal } = {}) {
    if (!fetchImpl) throw new Error(t("tts.fetchUnavailable"));
    const assets = resolveVoiceAssetUrls(voice, baseUrl);
    const buffers = {};

    for (const asset of assets) {
      if (signal?.aborted) throw new DOMException(t("tts.downloadCancelled"), "AbortError");
      let buffer = await readCached(asset.url);
      if (!buffer) {
        let response;
        try {
          response = await fetchImpl(asset.url, {
            signal,
            credentials: "same-origin",
            cache: "no-store",
          });
        } catch (error) {
          if (signal?.aborted || error?.name === "AbortError") {
            throw new DOMException(t("tts.downloadCancelled"), "AbortError");
          }
          throw new Error(
            t("tts.downloadAssetFailedDetail", {
              asset: asset.asset,
              name: voice.name,
              detail: error.message,
            }),
          );
        }
        if (!response || response.ok === false) {
          const status = response?.status ? ` (${response.status})` : "";
          throw new Error(
            t("tts.downloadAssetFailedStatus", {
              asset: asset.asset,
              name: voice.name,
              status,
            }),
          );
        }
        if (isHtmlResponse(response)) {
          throw new Error(missingVoiceAssetMessage(asset, voice));
        }
        try {
          buffer = await readResponseWithProgress(response, {
            signal,
            onProgress: (progress) =>
              onProgress?.({
                voiceId: voice.id,
                asset: asset.asset,
                ...progress,
                fromCache: false,
              }),
          });
        } catch (error) {
          if (signal?.aborted || error?.name === "AbortError") {
            throw new DOMException(t("tts.downloadCancelled"), "AbortError");
          }
          throw error;
        }
        if (isHtmlBuffer(buffer)) {
          throw new Error(missingVoiceAssetMessage(asset, voice));
        }
        await storeCached(asset, buffer);
      } else {
        onProgress?.({
          voiceId: voice.id,
          asset: asset.asset,
          loaded: buffer.byteLength,
          total: buffer.byteLength,
          percent: 100,
          fromCache: true,
        });
      }
      buffers[asset.asset] = buffer;
    }

    return { model: buffers.model, tokens: buffers.tokens };
  }

  async function deleteVoice(voice) {
    const assets = resolveVoiceAssetUrls(voice, baseUrl);
    for (const asset of assets) {
      await deleteCachedAsset(asset.url);
    }
    return true;
  }

  return {
    baseUrl,
    resolveAssets: (voice) => resolveVoiceAssetUrls(voice, baseUrl),
    has: hasVoice,
    load: loadVoice,
    delete: deleteVoice,
  };
}
