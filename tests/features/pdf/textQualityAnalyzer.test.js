import { describe, expect, it } from "vite-plus/test";
import { analyzeTextQuality } from "../../../features/pdf/textQualityAnalyzer.js";

describe("textQualityAnalyzer", () => {
  it("acepta español con tildes y ñ", () => {
    expect(analyzeTextQuality("La información está disponible para todos.").isCorrupt).toBe(false);
  });
  it("no confunde cirílico o CJK con caracteres inválidos", () => {
    expect(analyzeTextQuality("Это обычный текст на русском языке.").isCorrupt).toBe(false);
    expect(analyzeTextQuality("これは日本語の文章です。テキストを検索できます。").isCorrupt).toBe(
      false,
    );
  });
  it("detecta un solo carácter de reemplazo", () => {
    const result = analyzeTextQuality("Un texto normal con un glifo: \ufffd.");
    expect(result.isCorrupt).toBe(true);
    expect(result.details.replacementChars).toBe(1);
  });
  it("detecta caracteres de control", () => {
    const result = analyzeTextQuality("Texto dañado \u0001");
    expect(result.isCorrupt).toBe(true);
    expect(result.details.controlChars).toBe(1);
  });
  it("detecta mojibake", () => {
    expect(analyzeTextQuality("La mÃ¡quina no reconoce informaciÃ³n.").isCorrupt).toBe(true);
  });
  it("marca páginas sin capa de texto", () => {
    expect(analyzeTextQuality("").isCorrupt).toBe(true);
  });
});
