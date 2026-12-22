import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripPreload } from "../../scripts/prepare-tts-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("prepare-tts-runtime", () => {
  it("elimina el bloque de precarga del modelo de ejemplo del glue de sherpa", () => {
    const source = [
      "var Module=typeof Module!='undefined'?Module:{};",
      'if(!Module["expectedDataFileDownloads"]){',
      "  var preload = ['sherpa-onnx-wasm-main-tts.data'];",
      "  Module.preRun = [function(){ download(preload); }];",
      "}",
      "var arguments_=[];",
      "var other=1;",
    ].join("\n");
    const patched = stripPreload(source);
    expect(patched).toBe(
      [
        "var Module=typeof Module!='undefined'?Module:{};",
        "var arguments_=[];",
        "var other=1;",
      ].join("\n"),
    );
    expect(patched).not.toContain("expectedDataFileDownloads");
    expect(patched).not.toContain("sherpa-onnx-wasm-main-tts.data");
  });

  it("falla si el glue no contiene los marcadores esperados", () => {
    expect(() => stripPreload("var arguments_=[];")).toThrow(/bloque de precarga/);
    expect(() => stripPreload('if(!Module["expectedDataFileDownloads"]){}')).toThrow(
      /bloque de precarga/,
    );
    expect(() => stripPreload('if(!Module["expectedDataFileDownloads"]){ var x = 1; }')).toThrow(
      /bloque de precarga/,
    );
    expect(() =>
      stripPreload(
        [
          'if(!Module["expectedDataFileDownloads"]){',
          '  var x = "sherpa-onnx-wasm-main-tts.data";',
          "}",
          "var arguments_=[];",
          'var still = "sherpa-onnx-wasm-main-tts.data";',
        ].join("\n"),
      ),
    ).toThrow(/\.data de ejemplo/);
  });

  it("no altera el glue de piper-phonemize y el service worker cachea el runtime TTS", () => {
    const sw = readFileSync(path.join(ROOT, "public/ocr-sw.js"), "utf8");
    const cachePatternLine = sw.split("\n").find((line) => line.includes("OCR_ASSET_PATH_RE ="));
    expect(cachePatternLine).toContain("tts-runtime");
    expect(cachePatternLine).not.toContain("tts-models");
    const script = readFileSync(path.join(ROOT, "scripts/prepare-tts-runtime.mjs"), "utf8");
    expect(script).not.toContain("stripPreload(piper");
    expect(script).toContain("piper-phonemize-wasm-main.data");
  });
});
