import { describe, it, expect } from "vite-plus/test";
import { getPreviewText, normalizeTtsText, splitTtsText } from "../../../features/tts/ttsText.js";

describe("ttsText", () => {
  it("normaliza espacios, saltos de línea y caracteres invisibles", () => {
    expect(normalizeTtsText("  Hola\u00a0\u200bmundo \r\n  segunda\tfrase  ")).toBe(
      "Hola mundo\nsegunda frase",
    );
    expect(normalizeTtsText("a\n\n\n\nb")).toBe("a\n\nb");
    expect(normalizeTtsText(null)).toBe("");
    expect(normalizeTtsText("texto\x00con\x07control")).toBe("texto con control");
  });

  it("divide párrafos y frases cortas en fragmentos reproducibles", () => {
    const fragments = splitTtsText(
      "Hola mundo.\n\nEsta es la segunda frase del párrafo con más contenido. Y esta es otra.",
      { maxChars: 80, minChars: 20 },
    );
    expect(fragments.length).toBeGreaterThanOrEqual(2);
    for (const fragment of fragments) {
      expect(fragment.length).toBeLessThanOrEqual(80);
      expect(fragment).not.toMatch(/\s{2,}/);
    }
    expect(fragments.join(" ")).toContain("Hola mundo.");
    expect(fragments.join(" ")).toContain("segunda frase");
  });

  it("agrupa frases muy cortas sin superar el máximo", () => {
    const fragments = splitTtsText("Sí. Claro. Vamos.", { maxChars: 80, minChars: 15 });
    expect(fragments).toEqual(["Sí. Claro. Vamos."]);
  });

  it("divide frases japonesas cortas en fragmentos para resaltar por frase", () => {
    const fragments = splitTtsText(
      "日本語テスト\nこんにちは世界。\n今日は晴れています。日本語のテキストです。\nコーヒーを飲みますか？\n2026年12月22日。",
    );
    expect(fragments).toEqual([
      "日本語テスト こんにちは世界。",
      "今日は晴れています。",
      "日本語のテキストです。",
      "コーヒーを飲みますか？",
      "2026年12月22日。",
    ]);
  });

  it("parte frases largas priorizando pausas naturales o espacios", () => {
    const long =
      "Esta primera parte de la frase es bastante larga, y continúa con más palabras para " +
      "superar ampliamente el límite configurado sin cortar ninguna palabra por la mitad.";
    const fragments = splitTtsText(long, { maxChars: 90, minChars: 20 });
    expect(fragments.length).toBeGreaterThan(1);
    for (const fragment of fragments) {
      expect(fragment.length).toBeLessThanOrEqual(90);
    }
    expect(fragments.join(" ")).toBe(long);
  });

  it("devuelve una lista vacía para textos vacíos", () => {
    expect(splitTtsText("")).toEqual([]);
    expect(splitTtsText("   \n\n  ")).toEqual([]);
    expect(splitTtsText(null)).toEqual([]);
  });

  it("genera una vista previa con elipsis y sin cortar palabras", () => {
    const preview = getPreviewText(
      "Primera línea.\nSegunda línea con muchas palabras para la vista previa.",
      40,
    );
    expect(preview.endsWith("…")).toBe(true);
    expect(preview.length).toBeLessThanOrEqual(41);
    expect(preview).toContain("Primera");
    expect(getPreviewText("Texto corto", 320)).toBe("Texto corto");
    expect(getPreviewText("", 320)).toBe("");
  });
});
