const OCR_ASSET_CACHE = "kreader-ocr-assets-v2";
// Runtime OCR y TTS se guardan en Cache Storage tras la primera descarga. Las
// voces TTS (/tts-models/) se cachean bajo demanda desde la página.
const OCR_ASSET_PATH_RE = /\/ocr-(?:models|runtime)\/|\/tts-runtime\//;

function isHtmlResponse(response) {
  const contentType = String(response?.headers?.get?.("content-type") || "").toLowerCase();
  return contentType.includes("text/html");
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("kreader-ocr-assets-") && name !== OCR_ASSET_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode === "navigate") {
    // GitHub Pages cachea el HTML 10 minutos; pedirlo sin caché permite que
    // cada despliegue nuevo cargue sus chunks y su worker actualizados.
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !OCR_ASSET_PATH_RE.test(url.pathname)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(OCR_ASSET_CACHE);
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached) {
        // Las cachés antiguas pudieron guardar el index.html que Vite devuelve
        // con estado 200 para rutas inexistentes; no debe reutilizarse.
        if (!isHtmlResponse(cached)) return cached;
        try {
          await cache.delete(request);
        } catch {
          // Si no se puede borrar, se continúa con la red.
        }
      }

      let response;
      try {
        response = await fetch(request);
      } catch {
        return new Response("Recurso no encontrado", {
          status: 404,
          statusText: "Not Found",
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (isHtmlResponse(response)) {
        return new Response("Recurso no encontrado", {
          status: 404,
          statusText: "Not Found",
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      if (response.ok && response.status === 200) {
        try {
          await cache.put(request, response.clone());
        } catch {
          // Si el almacenamiento está lleno, la respuesta sigue funcionando.
        }
      }
      return response;
    })(),
  );
});
