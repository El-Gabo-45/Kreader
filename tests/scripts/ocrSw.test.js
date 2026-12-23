import { describe, it, expect, vi } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SW_SOURCE = readFileSync(path.join(ROOT, "public/ocr-sw.js"), "utf8");
const CACHE_NAME = "kreader-ocr-assets-v2";

function cacheKey(request) {
  return typeof request === "string" ? request : request.url;
}

class FakeCache {
  constructor() {
    this.entries = new Map();
  }
  async match(request) {
    const response = this.entries.get(cacheKey(request));
    return response ? response.clone() : undefined;
  }
  async put(request, response) {
    this.entries.set(cacheKey(request), response.clone());
  }
  async delete(request) {
    return this.entries.delete(cacheKey(request));
  }
}

class FakeCacheStorage {
  constructor(names = []) {
    this.caches = new Map(names.map((name) => [name, new FakeCache()]));
  }
  async open(name) {
    if (!this.caches.has(name)) this.caches.set(name, new FakeCache());
    return this.caches.get(name);
  }
  async keys() {
    return [...this.caches.keys()];
  }
  async delete(name) {
    return this.caches.delete(name);
  }
}

function loadServiceWorker({ cacheStorage, fetchImpl }) {
  const listeners = new Map();
  const self = {
    location: { origin: "https://example.test" },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
    addEventListener: (type, handler) => listeners.set(type, handler),
  };
  new Function("self", "caches", "fetch", "Response", SW_SOURCE)(
    self,
    cacheStorage,
    fetchImpl,
    Response,
  );
  return { self, listeners };
}

function dispatchFetch(listeners, request) {
  let responsePromise = null;
  listeners.get("fetch")({
    request,
    respondWith: (value) => {
      responsePromise = Promise.resolve(value);
    },
  });
  return responsePromise;
}

describe("ocr-sw", () => {
  it("no cachea HTML y lo convierte en 404 para rutas de assets", async () => {
    const url = "https://example.test/tts-runtime/ja/frontend.js";
    const cacheStorage = new FakeCacheStorage();
    const fetchImpl = vi.fn(
      async () =>
        new Response("<!doctype html><html><body>fallback</body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );
    const { listeners } = loadServiceWorker({ cacheStorage, fetchImpl });
    const response = await dispatchFetch(listeners, { url, method: "GET", mode: "cors" });
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Recurso no encontrado");

    const cache = await cacheStorage.open(CACHE_NAME);
    expect(await cache.match(url)).toBeUndefined();
  });

  it("purga entradas HTML envenenadas, cachea el asset válido y lo reutiliza", async () => {
    const url = "https://example.test/tts-runtime/ja/frontend.js";
    const cacheStorage = new FakeCacheStorage();
    const cache = await cacheStorage.open(CACHE_NAME);
    await cache.put(
      url,
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const fetchImpl = vi.fn(
      async () =>
        new Response("export class Frontend {}", {
          status: 200,
          headers: { "content-type": "text/javascript" },
        }),
    );
    const { listeners } = loadServiceWorker({ cacheStorage, fetchImpl });

    const first = await dispatchFetch(listeners, { url, method: "GET", mode: "cors" });
    expect(await first.text()).toContain("Frontend");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const second = await dispatchFetch(listeners, { url, method: "GET", mode: "cors" });
    expect(await second.text()).toContain("Frontend");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const cached = await cache.match(url);
    expect(cached.headers.get("content-type")).toContain("text/javascript");
  });

  it("purga las cachés antiguas al activarse y reclama los clientes", async () => {
    const cacheStorage = new FakeCacheStorage(["kreader-ocr-assets-v1", CACHE_NAME, "otra-cache"]);
    const { self, listeners } = loadServiceWorker({
      cacheStorage,
      fetchImpl: vi.fn(async () => new Response("ok")),
    });
    let activation;
    listeners.get("activate")({
      waitUntil: (promise) => {
        activation = promise;
      },
    });
    await activation;
    expect(await cacheStorage.keys()).toEqual([CACHE_NAME, "otra-cache"]);
    expect(self.clients.claim).toHaveBeenCalled();
  });
});
