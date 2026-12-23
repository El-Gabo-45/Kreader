import { describe, it, expect } from "vite-plus/test";
import { gzipSync } from "fflate";
import {
  JAPANESE_DICT_FILES,
  loadJapanesePhonemizer,
  phonemizeJapaneseLabels,
  prepareJapaneseGlue,
  splitJapaneseSentences,
} from "../../../features/tts/japanesePhonemizer.js";
import { COFFEE_LABELS, HELLO_WORLD_LABELS } from "./japaneseLabelsFixture.js";

function makeLabel(phone, { a1 = "xx", a2 = "xx", a3 = "xx", f1 = "xx", e3 = "xx" } = {}) {
  return `xx^x-${phone}+x=xx/A:${a1}+${a2}+${a3}/B:xx-xx_xx/C:xx_xx+xx/D:xx+xx_xx/E:xx_xx!${e3}_xx-xx/F:${f1}_xx#xx_xx@xx_xx|xx_xx`;
}

function phonemesToString(codepoints) {
  return String.fromCodePoint(...codepoints);
}

describe("japanesePhonemizer", () => {
  it("divide frases japonesas sin romper decimales", () => {
    expect(splitJapaneseSentences("こんにちは。元気ですか？")).toEqual([
      "こんにちは。",
      "元気ですか？",
    ]);
    expect(splitJapaneseSentences("「本当？」次！")).toEqual(["「本当？」", "次！"]);
    expect(splitJapaneseSentences("1.5メートル進む。")).toEqual(["1.5メートル進む。"]);
    expect(splitJapaneseSentences("   ")).toEqual([]);
    expect(splitJapaneseSentences(null)).toEqual([]);
  });

  it("convierte etiquetas full-context reales a IPA con prosodia", () => {
    expect(phonemesToString(phonemizeJapaneseLabels(HELLO_WORLD_LABELS))).toBe(
      "ko↑ɴnitɕiwase↓kai.",
    );
    expect(phonemesToString(phonemizeJapaneseLabels(COFFEE_LABELS))).toBe(
      "ko↑ohi↓io#no↑mima↓sɯka?",
    );
  });

  it("aplica pausas, devozamiento, pregunta final y descarta fonemas desconocidos", () => {
    const labels = [
      makeLabel("sil"),
      makeLabel("pau"),
      makeLabel("A"),
      makeLabel("xx"),
      makeLabel("I"),
      makeLabel("sil", { e3: 1 }),
    ];
    expect(phonemesToString(phonemizeJapaneseLabels(labels))).toBe(",ai?");
    expect(phonemizeJapaneseLabels(null)).toEqual([]);
    expect(phonemizeJapaneseLabels([])).toEqual([]);
  });

  it("adapta el glue ESM de wasm-bindgen para evaluarlo aislado", () => {
    const glue = [
      "export class Frontend {",
      "  constructor(bytes, lengths) { this.size = bytes.length; this.parts = lengths.length; }",
      "  analyze(text) { return text; }",
      "}",
      "async function __wbg_init(module) { return module; }",
      "function initSync() {}",
      "export { initSync, __wbg_init as default };",
      "const fallback = import.meta.url;",
    ].join("\n");
    const prepared = prepareJapaneseGlue(glue);
    expect(prepared).not.toContain("export ");
    expect(prepared).not.toContain("import.meta");
    const api = new Function(prepared)();
    expect(typeof api.init).toBe("function");
    expect(typeof api.Frontend).toBe("function");
    expect(new api.Frontend(new Uint8Array(3), new Uint32Array(2))).toMatchObject({
      size: 3,
      parts: 2,
    });
  });

  it("carga el WASM y descomprime el diccionario, e informa del progreso", async () => {
    const gz = JAPANESE_DICT_FILES.map((_, index) =>
      gzipSync(Uint8Array.from({ length: index + 1 }, () => 1)),
    );
    const glue = `
      export class Frontend {
        constructor(bytes, lengths) {
          globalThis.__jaFrontend = { bytes: Array.from(bytes), lengths: Array.from(lengths) };
        }
        analyze(text) { return JSON.stringify([[], ["x^x-sil+a=x", "x^sil-a+x=xx", "x^a-sil+x=xx"]]); }
        free() { globalThis.__jaFrontendFreed = true; }
      }
      async function __wbg_init(bytes) { globalThis.__jaInit = Array.from(bytes); }
      export { initSync, __wbg_init as default };
    `;
    const fetched = [];
    const progress = [];
    const base = "https://example.test/tts-runtime/ja/";
    const phonemizer = await loadJapanesePhonemizer({
      baseUrl: base,
      onProgress: (item) => progress.push(item),
      fetchImpl: async (url) => {
        fetched.push(url);
        if (url === `${base}frontend.js`) {
          return { ok: true, status: 200, text: async () => glue };
        }
        if (url === `${base}frontend_bg.wasm`) {
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () => Uint8Array.from([9, 8, 7]).buffer,
          };
        }
        const index = JAPANESE_DICT_FILES.findIndex((name) => url === `${base}${name}.gz`);
        if (index >= 0) {
          const bytes = gz[index];
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () =>
              bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          };
        }
        return { ok: false, status: 404 };
      },
    });

    expect(fetched).toHaveLength(2 + JAPANESE_DICT_FILES.length);
    expect(globalThis.__jaInit).toEqual([9, 8, 7]);
    expect(globalThis.__jaFrontend.lengths).toEqual(
      JAPANESE_DICT_FILES.map((_, index) => index + 1),
    );
    expect(globalThis.__jaFrontend.bytes).toHaveLength(
      JAPANESE_DICT_FILES.reduce((sum, _, index) => sum + index + 1, 0),
    );
    expect(progress.map((item) => item.stage)).toEqual(["download", "dictionary"]);
    expect(phonemizer.phonemize("テスト")).toEqual([[97, 46]]);
    phonemizer.dispose();
    expect(globalThis.__jaFrontendFreed).toBe(true);
    delete globalThis.__jaFrontend;
    delete globalThis.__jaFrontendFreed;
    delete globalThis.__jaInit;
  });

  it("acepta diccionarios ya descomprimidos por el servidor (Content-Encoding: gzip)", async () => {
    const glue = `
      export class Frontend {
        constructor(bytes, lengths) {
          globalThis.__jaPlainArgs = { bytes: Array.from(bytes), lengths: Array.from(lengths) };
        }
        analyze() { return JSON.stringify([[], []]); }
        free() {}
      }
      async function __wbg_init() {}
      export { initSync, __wbg_init as default };
    `;
    const base = "https://example.test/tts-runtime/ja/";
    const phonemizer = await loadJapanesePhonemizer({
      baseUrl: base,
      fetchImpl: async (url) => {
        if (url === `${base}frontend.js`) {
          return { ok: true, status: 200, text: async () => glue };
        }
        if (url === `${base}frontend_bg.wasm`) {
          return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1) };
        }
        const index = JAPANESE_DICT_FILES.findIndex((name) => url === `${base}${name}.gz`);
        if (index >= 0) {
          const bytes = Uint8Array.from({ length: index + 1 }, () => 1);
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () =>
              bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          };
        }
        return { ok: false, status: 404 };
      },
    });
    expect(globalThis.__jaPlainArgs.lengths).toEqual(
      JAPANESE_DICT_FILES.map((_, index) => index + 1),
    );
    expect(globalThis.__jaPlainArgs.bytes).toHaveLength(36);
    phonemizer.dispose();
    delete globalThis.__jaPlainArgs;
  });

  it("informa de errores de red del fonemizador", async () => {
    await expect(
      loadJapanesePhonemizer({
        baseUrl: "https://example.test/tts-runtime/ja/",
        fetchImpl: async () => ({ ok: false, status: 503 }),
      }),
    ).rejects.toThrow(/fonemizador japonés \(503\)/);
    await expect(
      loadJapanesePhonemizer({ baseUrl: "https://example.test/ja/", fetchImpl: null }),
    ).rejects.toThrow(/fetch/);
  });

  it("rechaza HTML del servidor en lugar de evaluarlo como JavaScript o WASM", async () => {
    const base = "https://example.test/tts-runtime/ja/";
    const html = "<!doctype html><html><body>fallback de Vite</body></html>";
    const glue = `
      export class Frontend {
        constructor() { globalThis.__jaShouldNotLoad = true; }
        analyze() { return JSON.stringify([[], []]); }
        free() {}
      }
      async function __wbg_init() {}
      export { initSync, __wbg_init as default };
    `;
    const okBytes = (bytes) => ({
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
    const gz = gzipSync(Uint8Array.from([1, 2, 3]));
    const makeFetch =
      ({ htmlUrl }) =>
      async (url) => {
        if (url === `${base}frontend.js`) {
          if (htmlUrl === url) {
            return { ok: true, status: 200, text: async () => html };
          }
          return { ok: true, status: 200, text: async () => glue };
        }
        if (url === `${base}frontend_bg.wasm`) {
          if (htmlUrl === url) {
            return {
              ok: true,
              status: 200,
              headers: { get: () => "text/html; charset=utf-8" },
              arrayBuffer: async () => new TextEncoder().encode(html).buffer,
            };
          }
          return okBytes(Uint8Array.from([0, 97, 115, 109]));
        }
        if (JAPANESE_DICT_FILES.some((name) => url === `${base}${name}.gz`)) {
          return okBytes(gz);
        }
        return { ok: false, status: 404 };
      };

    await expect(
      loadJapanesePhonemizer({
        baseUrl: base,
        fetchImpl: makeFetch({ htmlUrl: `${base}frontend.js` }),
      }),
    ).rejects.toThrow(/devolvió HTML/);
    expect(globalThis.__jaShouldNotLoad).toBeUndefined();

    await expect(
      loadJapanesePhonemizer({
        baseUrl: base,
        fetchImpl: makeFetch({ htmlUrl: `${base}frontend_bg.wasm` }),
      }),
    ).rejects.toThrow(/devolvió HTML/);
    expect(globalThis.__jaShouldNotLoad).toBeUndefined();
  });
});
