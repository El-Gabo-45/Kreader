import { describe, it, expect } from "vite-plus/test";
import {
  TTS_ENGINE_PREFERENCES,
  TTS_SETTINGS_KEY,
  clampTtsSpeed,
  detectLocalTtsSupport,
  formatBytes,
  formatLanguageLabel,
  formatSpeedLabel,
  listSystemLanguages,
  loadTtsSettings,
  normalizeTtsSettings,
  pickSystemVoice,
  resolveTtsEngineMode,
  saveTtsSettings,
  selectPiperVoice,
} from "../../../features/tts/ttsModel.js";
import {
  TTS_CATALOG,
  TTS_DEFAULT_VOICE_ID,
  TTS_LANGUAGES,
  TTS_RUNTIME_VERSION,
  describeVoiceLicense,
  formatVoiceSize,
  getDefaultTtsVoiceForLanguage,
  getTtsVoice,
  getTtsVoicesForLanguage,
} from "../../../features/tts/ttsCatalog.js";

function makeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    dump: () => Object.fromEntries(store),
  };
}

describe("ttsModel", () => {
  it("limita y redondea la velocidad al rango admitido", () => {
    expect(clampTtsSpeed(0.1)).toBe(0.5);
    expect(clampTtsSpeed(5)).toBe(2);
    expect(clampTtsSpeed("1.26")).toBe(1.3);
    expect(clampTtsSpeed("no-numero")).toBe(1);
    expect(formatSpeedLabel(1.25)).toBe("1.3×");
  });

  it("normaliza, guarda y carga preferencias con respaldo seguro", () => {
    expect(normalizeTtsSettings(null)).toEqual({
      engine: "auto",
      speed: 1,
      voiceId: TTS_DEFAULT_VOICE_ID,
      systemVoiceURI: "",
    });
    expect(
      normalizeTtsSettings({
        engine: "desconocido",
        speed: 9,
        voiceId: "no-existe",
        systemVoiceURI: 42,
      }),
    ).toEqual({
      engine: "auto",
      speed: 2,
      voiceId: TTS_DEFAULT_VOICE_ID,
      systemVoiceURI: "",
    });

    for (const engine of TTS_ENGINE_PREFERENCES) {
      expect(normalizeTtsSettings({ engine }).engine).toBe(engine);
    }

    const storage = makeStorage();
    const settings = {
      engine: "system",
      speed: 1.4,
      voiceId: "es-MX-ald-medium",
      systemVoiceURI: "voice-mx",
    };
    saveTtsSettings(settings, storage);
    expect(JSON.parse(storage.dump()[TTS_SETTINGS_KEY])).toEqual(settings);
    expect(loadTtsSettings(storage)).toEqual(settings);
  });

  it("tolera almacenamiento ausente, roto o bloqueado", () => {
    expect(loadTtsSettings(null)).toMatchObject({ engine: "auto", speed: 1 });
    const broken = makeStorage({ [TTS_SETTINGS_KEY]: "{no-json" });
    expect(loadTtsSettings(broken)).toMatchObject({ speed: 1 });
    const throwing = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("lleno");
      },
    };
    expect(loadTtsSettings(throwing)).toMatchObject({ engine: "auto" });
    expect(() => saveTtsSettings({ engine: "auto" }, throwing)).not.toThrow();
    expect(() => saveTtsSettings({ engine: "auto" }, null)).not.toThrow();
  });

  it("detecta soporte local y resuelve el motor efectivo con respaldo", () => {
    expect(detectLocalTtsSupport({})).toBe(false);
    expect(
      detectLocalTtsSupport({
        Worker: function Worker() {},
        WebAssembly: {},
        AudioContext: function AudioContext() {},
      }),
    ).toBe(true);
    expect(
      detectLocalTtsSupport({
        Worker: function Worker() {},
        WebAssembly: {},
        webkitAudioContext: function AudioContext() {},
      }),
    ).toBe(true);

    expect(resolveTtsEngineMode("auto", { localSupported: true, systemSupported: true })).toBe(
      "piper",
    );
    expect(resolveTtsEngineMode("auto", { localSupported: false, systemSupported: true })).toBe(
      "system",
    );
    expect(resolveTtsEngineMode("auto", { localSupported: false, systemSupported: false })).toBe(
      null,
    );
    expect(resolveTtsEngineMode("piper", { localSupported: false, systemSupported: true })).toBe(
      null,
    );
    expect(resolveTtsEngineMode("system", { localSupported: true, systemSupported: true })).toBe(
      "system",
    );
    expect(resolveTtsEngineMode("raro", { localSupported: true, systemSupported: true })).toBe(
      "piper",
    );
  });

  it("elige la voz del sistema por URI, idioma exacto, familia o primera", () => {
    const voices = [
      { name: "English", lang: "en-US", voiceURI: "en" },
      { name: "Español", lang: "es-ES", voiceURI: "es" },
      { name: "México", lang: "es-MX", voiceURI: "mx" },
    ];
    expect(pickSystemVoice(voices, { voiceURI: "mx", language: "es-ES" })).toMatchObject({
      voiceURI: "mx",
    });
    expect(pickSystemVoice(voices, { language: "es-ES" })).toMatchObject({ voiceURI: "es" });
    expect(pickSystemVoice(voices, { language: "es-AR" })).toMatchObject({ voiceURI: "es" });
    expect(pickSystemVoice(voices, { language: "fr-FR" })).toMatchObject({ voiceURI: "en" });
    expect(pickSystemVoice(voices, {})).toMatchObject({ voiceURI: "en" });
    expect(pickSystemVoice([], { language: "es-ES" })).toBeNull();
    expect(pickSystemVoice(null)).toBeNull();
  });

  it("formatea bytes, etiquetas de idioma y listas de voces del sistema", () => {
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(512)).toBe("1 KB");
    expect(formatBytes(1024 * 1024 * 2.5)).toBe("2.5 MB");
    expect(formatLanguageLabel("es-ES")).toBeTruthy();
    expect(
      listSystemLanguages([{ lang: "es-ES" }, { lang: "es-ES" }, { lang: "en-US" }, {}]).map(
        (item) => item.code,
      ),
    ).toEqual(expect.arrayContaining(["es-ES", "en-US", "und"]));
  });

  it("selecciona voces Piper y describe licencias y tamaños", () => {
    expect(selectPiperVoice("es-MX-ald-medium")).toMatchObject({ language: "es-MX" });
    expect(selectPiperVoice("desconocida")).toMatchObject({ id: TTS_DEFAULT_VOICE_ID });
    expect(getTtsVoice("no-existe")).toBeNull();
    expect(getTtsVoicesForLanguage("es-ES")).toHaveLength(2);
    expect(getDefaultTtsVoiceForLanguage("es-ES")).toMatchObject({
      id: TTS_DEFAULT_VOICE_ID,
    });
    expect(getDefaultTtsVoiceForLanguage("fr-FR")).toMatchObject({
      id: "fr-FR-siwis-medium",
    });
    expect(getDefaultTtsVoiceForLanguage("xx-XX")).toBeNull();
    for (const voice of TTS_CATALOG) {
      expect(voice.modelPath).toMatch(/^tts-models\/.+\/model\.onnx$/);
      expect(voice.tokensPath).toMatch(/^tts-models\/.+\/tokens\.txt$/);
      if (voice.source !== "huggingface") {
        expect(voice.releaseAsset).toMatch(/-int8\.tar\.bz2$/);
      }
      expect(voice.license?.name).toBeTruthy();
      expect(voice.license?.url).toMatch(/^https:\/\//);
      expect(formatVoiceSize(voice)).toMatch(/MB$/);
      expect(describeVoiceLicense(voice)).toContain(voice.license.name);
    }
    expect(TTS_RUNTIME_VERSION).toBe("2.0.4");
    const codes = TTS_LANGUAGES.map((language) => language.code);
    expect(codes.slice(0, 5)).toEqual(["es-ES", "es-MX", "en-US", "de-DE", "fr-FR"]);
    expect(codes.length).toBeGreaterThan(10);
    expect(codes).toContain("hi-IN");
    expect(codes).toContain("zh-CN");
    expect(codes).toContain("ar-JO");
  });
});
