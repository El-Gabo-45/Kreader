import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  injectOnnxMetadata,
  readOnnxMetadata,
  stripPreload,
  tokensFromPhonemeIdMap,
} from "../../scripts/prepare-tts-runtime.mjs";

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

  it("genera tokens.txt solo con símbolos de un codepoint y sin relleno inválido", () => {
    const text = tokensFromPhonemeIdMap({
      num_symbols: 256,
      phoneme_id_map: {
        _: [0],
        a: [1],
        aɪ: [2],
        b: [3],
        "↑": [4],
        "": [5],
        " ": [6],
      },
    });
    expect(text).toBe("_ 0\na 1\nb 3\n↑ 4\n  6\n");
    expect(text).not.toContain("unk_");
    expect(() => tokensFromPhonemeIdMap({})).toThrow(/phoneme_id_map/);
  });

  it("inyecta y actualiza metadata_props en un ModelProto ONNX", () => {
    const encoder = new TextEncoder();
    const producer = encoder.encode("pytorch");
    const base = Uint8Array.from([0x08, 0x08, 0x12, producer.length, ...producer]);

    const first = injectOnnxMetadata(base, {
      model_type: "vits",
      comment: "piper",
      language: "ja",
      ignored: undefined,
    });
    expect(Array.from(first.subarray(0, base.length))).toEqual(Array.from(base));
    expect(readOnnxMetadata(first)).toEqual({
      model_type: "vits",
      comment: "piper",
      language: "ja",
    });

    const second = injectOnnxMetadata(first, {
      language: "Japanese",
      sample_rate: "22050",
      n_speakers: "2",
    });
    expect(Array.from(second.subarray(0, base.length))).toEqual(Array.from(base));
    expect(readOnnxMetadata(second)).toEqual({
      model_type: "vits",
      comment: "piper",
      language: "Japanese",
      sample_rate: "22050",
      n_speakers: "2",
    });

    expect(() => readOnnxMetadata(Uint8Array.from([0x72, 0x10]))).toThrow(/truncado/);
  });

  it("prepara los recursos del fonemizador japonés y los modelos Piper de HuggingFace", () => {
    const script = readFileSync(path.join(ROOT, "scripts/prepare-tts-runtime.mjs"), "utf8");
    expect(script).toContain("prepareJapanesePhonemizer");
    expect(script).toContain("@yomiscript/ja-accent");
    expect(script).toContain("receptron/yomiscript-ja-dict");
    expect(script).toContain("injectOnnxMetadata");
    expect(script).toContain('"ja"');
  });
});
