import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  buildDomTextMap,
  createDomRangesForSpan,
  findFragmentRange,
  findSelectionStartIndex,
  sliceTextMap,
  sliceTextMapByRange,
} from "../../../features/tts/ttsTextMap.js";

describe("ttsTextMap", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mapea spans de PDF tolerando espacios y saltos de línea al buscar fragmentos", () => {
    document.body.innerHTML =
      '<div id="viewer"><div class="textLayer" data-page-number="1">' +
      "<span>Hola mundo.</span><span>Esto es una prueba larga.</span>" +
      "</div></div>";
    const layer = document.querySelector(".textLayer");
    const map = buildDomTextMap(layer);

    expect(map.text).toBe("Hola mundo. Esto es una prueba larga.");
    const match = findFragmentRange(map, "Hola mundo. Esto es una prueba larga.", 0);
    expect(match).toEqual({ start: 0, end: map.text.length });

    const second = findFragmentRange(map, "Esto es una\nprueba larga.", 0);
    expect(second).not.toBeNull();
    expect(map.text.slice(second.start, second.end)).toBe("Esto es una prueba larga.");
    expect(findFragmentRange(map, "no aparece", 0)).toBeNull();

    const ranges = createDomRangesForSpan(map, second.start, second.end);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].range.toString()).toBe("Esto es una prueba larga.");
  });

  it("tolera espacios ausentes en el DOM al buscar fragmentos unidos por TTS", () => {
    document.body.innerHTML =
      '<div class="textLayer" data-page-number="1">' +
      "<span>日本語テスト</span><span>こんにちは世界。今日は晴れています。</span>" +
      "</div>";
    const map = buildDomTextMap(document.querySelector(".textLayer"));
    expect(map.text).toBe("日本語テスト こんにちは世界。今日は晴れています。");

    const match = findFragmentRange(map, "日本語テスト こんにちは世界。 今日は晴れています。", 0);
    expect(match).not.toBeNull();
    expect(map.text.slice(match.start, match.end)).toBe(map.text);

    const ranges = createDomRangesForSpan(map, match.start, match.end);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].range.toString()).toContain("今日は晴れています。");
  });

  it("calcula el inicio de una selección y recorta el mapa desde ahí", () => {
    document.body.innerHTML =
      '<div class="textLayer"><span>Primera parte.</span><span>Segunda parte.</span></div>';
    const spans = document.querySelectorAll(".textLayer span");
    const range = document.createRange();
    range.setStart(spans[1].firstChild, 8);
    range.setEnd(spans[1].firstChild, 13);

    const map = buildDomTextMap(document.querySelector(".textLayer"));
    const start = findSelectionStartIndex(map, range);
    expect(map.text.slice(start)).toBe("parte.");

    const sliced = sliceTextMap(map, start);
    expect(sliced.text).toBe("parte.");
    expect(sliced.positions).toHaveLength(sliced.text.length);
  });

  it("recorta el mapa al rango DOM visible y descarta texto fuera de ese rango", () => {
    document.body.innerHTML = `
      <div class="textLayer">
        <p id="visible">Texto visible de la página actual.</p>
        <p id="hidden">Texto de otra página que no debe narrarse.</p>
      </div>
    `;
    const visible = document.getElementById("visible");
    const range = document.createRange();
    range.selectNodeContents(visible);

    const map = buildDomTextMap(document.querySelector(".textLayer"));
    const sliced = sliceTextMapByRange(map, range);

    expect(sliced).not.toBeNull();
    expect(sliced.text).toBe("Texto visible de la página actual.");
    expect(sliced.text).not.toContain("otra página");
    expect(sliced.positions).toHaveLength(sliced.text.length);
    expect(sliced.positions.every((pos) => pos.node && visible.contains(pos.node))).toBe(true);

    const outside = document.createRange();
    outside.setStart(document.getElementById("hidden").firstChild, 0);
    outside.collapse(true);
    expect(sliceTextMapByRange(map, outside)).toBeNull();
  });
});
