import { describe, expect, it } from "vite-plus/test";
import {
  detectTtsLanguage,
  normalizeTtsLanguage,
} from "../../../features/tts/ttsLanguage.js";

describe("ttsLanguage", () => {
  it("detecta idiomas por escritura y por palabras frecuentes", () => {
    expect(detectTtsLanguage("こんにちは世界")).toBe("ja-JP");
    expect(detectTtsLanguage("日本語")).toBe("ja-JP");
    expect(detectTtsLanguage("你好世界")).toBe("zh-CN");
    expect(detectTtsLanguage("Hola, ¿cómo estás?")).toBe("es-ES");
    expect(detectTtsLanguage("Hello, how are you?")).toBe("en-US");
    expect(detectTtsLanguage("Bonjour, comment allez-vous ?")).toBe("fr-FR");
    expect(detectTtsLanguage("Hallo, wie geht es Ihnen?")).toBe("de-DE");
    expect(detectTtsLanguage("Olá, como você está?")).toBe("pt-BR");
    expect(detectTtsLanguage("Ciao, come stai?")).toBe("it-IT");
    expect(detectTtsLanguage("Привет, как дела?")).toBe("ru-RU");
    expect(detectTtsLanguage("Привіт, як справи?")).toBe("uk-UA");
    expect(detectTtsLanguage("مرحبا بالعالم")).toBe("ar-JO");
    expect(detectTtsLanguage("سلام دنیا")).toBe("fa-IR");
    expect(detectTtsLanguage("Γεια σου κόσμε")).toBe("el-GR");
    expect(detectTtsLanguage("नमस्ते दुनिया")).toBe("hi-IN");
    expect(detectTtsLanguage("Dzień dobry, jak się masz?")).toBe("pl-PL");
    expect(detectTtsLanguage("Merhaba dünya")).toBe("tr-TR");
    expect(detectTtsLanguage("Le petit prince")).toBe("fr-FR");
    expect(detectTtsLanguage("仕事")).toBe("ja-JP");
    expect(detectTtsLanguage("The quick brown fox jumps over the lazy dog")).toBe("en-US");
  });

  it("respeta la variante regional del idioma de respaldo y tolera etiquetas", () => {
    expect(detectTtsLanguage("Hola mundo", { fallback: "es-MX" })).toBe("es-MX");
    expect(detectTtsLanguage("This is a test", { fallback: "en-GB" })).toBe("en-GB");
    expect(detectTtsLanguage("", { fallback: "fr-FR" })).toBe("fr-FR");
    expect(normalizeTtsLanguage("en_GB")).toBe("en-GB");
    expect(normalizeTtsLanguage("spa")).toBe("es-ES");
    expect(normalizeTtsLanguage("xx-XX", "es-MX")).toBe("es-MX");
  });
});
