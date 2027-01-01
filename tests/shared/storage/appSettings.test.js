import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import {
  ACCENT_PRESETS,
  APP_SETTINGS_KEY,
  DEFAULT_APP_SETTINGS,
  applyAccentColor,
  clampEpubFontSize,
  clampPdfScale,
  getAccentVariables,
  hexToRgba,
  LIBRARY_NAME_MAX_LENGTH,
  loadAppSettings,
  normalizeAccentColor,
  normalizeAppSettings,
  normalizeHexColor,
  normalizeLibraryName,
  saveAppSettings,
  updateAppSettings,
} from "../../../shared/storage/appSettings.js";

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    },
  };
}

describe("appSettings", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty("--accent");
    document.documentElement.style.removeProperty("--accent-soft");
    document.documentElement.style.removeProperty("--focus-ring");
    vi.restoreAllMocks();
  });

  it("normaliza colores hexadecimales y valores inválidos", () => {
    expect(normalizeHexColor("#ABC")).toBe("#aabbcc");
    expect(normalizeHexColor("2F6FEB")).toBe("#2f6feb");
    expect(normalizeHexColor("no-es-color")).toBe("");
    expect(normalizeAccentColor("")).toBe("");
    expect(normalizeAccentColor(null)).toBe("");
    expect(hexToRgba("#2f6feb", 0.5)).toBe("rgba(47, 111, 235, 0.5)");
    expect(getAccentVariables("")).toBeNull();
    expect(getAccentVariables("#123456")).toEqual({
      "--accent": "#123456",
      "--accent-soft": "rgba(18, 52, 86, 0.14)",
      "--focus-ring": "#123456",
    });
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(5);
  });

  it("limita zoom PDF y tamaño EPUB con pasos seguros", () => {
    expect(clampPdfScale(0.1)).toBe(0.5);
    expect(clampPdfScale(10)).toBe(4);
    expect(clampPdfScale(1.62)).toBe(1.5);
    expect(clampPdfScale(2.1)).toBe(2);
    expect(clampPdfScale("x")).toBe(DEFAULT_APP_SETTINGS.pdfScale);
    expect(clampEpubFontSize(10)).toBe(50);
    expect(clampEpubFontSize(900)).toBe(300);
    expect(clampEpubFontSize(123)).toBe(120);
    expect(clampEpubFontSize(undefined)).toBe(DEFAULT_APP_SETTINGS.epubFontSize);
  });

  it("guarda y restaura ajustes normalizados tolerando datos corruptos", () => {
    const storage = createMemoryStorage();
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS);

    storage.setItem(APP_SETTINGS_KEY, "{roto");
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS);

    const saved = updateAppSettings(
      {
        theme: "dark",
        accentColor: "ABC",
        pdfScale: 9,
        epubFontSize: 20,
        syncEnabled: false,
      },
      { storage },
    );
    expect(saved).toEqual({
      theme: "dark",
      accentColor: "#aabbcc",
      fontStyle: "system",
      pdfScale: 4,
      epubFontSize: 50,
      syncEnabled: false,
      locale: "es",
      libraryName: "",
      dictionaryShortcut: "Shift",
      vocabularyEnabled: true,
    });
    expect(loadAppSettings(storage)).toEqual(saved);

    expect(normalizeAppSettings({ theme: "raro", syncEnabled: 0 })).toMatchObject({
      theme: "system",
      syncEnabled: false,
    });
  });

  it("normaliza y guarda el nombre personalizado de la biblioteca", () => {
    expect(normalizeLibraryName("  Mi   biblioteca  ")).toBe("Mi biblioteca");
    expect(normalizeLibraryName(null)).toBe("");
    expect(normalizeLibraryName("x".repeat(LIBRARY_NAME_MAX_LENGTH + 20))).toHaveLength(
      LIBRARY_NAME_MAX_LENGTH,
    );

    const storage = createMemoryStorage();
    const saved = saveAppSettings({ libraryName: "  Estantería   principal " }, storage);
    expect(saved.libraryName).toBe("Estantería principal");
    expect(loadAppSettings(storage).libraryName).toBe("Estantería principal");

    const cleared = saveAppSettings({ ...saved, libraryName: "   " }, storage);
    expect(cleared.libraryName).toBe("");
    expect(loadAppSettings(storage).libraryName).toBe("");
  });

  it("actualiza ajustes parcialmente y notifica el cambio sin romper si falla el evento", () => {
    const storage = createMemoryStorage();
    const listener = vi.fn();
    document.addEventListener("kreader:settings-changed", listener);
    const next = updateAppSettings(
      { pdfScale: 2, accentColor: "#112233" },
      { storage, source: "test" },
    );
    expect(next).toMatchObject({ pdfScale: 2, accentColor: "#112233" });
    expect(storage.getItem(APP_SETTINGS_KEY)).toContain('"pdfScale":2');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].detail).toMatchObject({
      source: "test",
      patch: { pdfScale: 2, accentColor: "#112233" },
    });

    const second = updateAppSettings({ epubFontSize: 140 }, { storage, notify: false });
    expect(second.epubFontSize).toBe(140);
    expect(listener).toHaveBeenCalledTimes(1);
    document.removeEventListener("kreader:settings-changed", listener);
  });

  it("aplica y restablece variables CSS de color de acento", () => {
    const root = document.createElement("div");
    applyAccentColor("#7c4dff", root);
    expect(root.style.getPropertyValue("--accent")).toBe("#7c4dff");
    expect(root.style.getPropertyValue("--accent-soft")).toBe("rgba(124, 77, 255, 0.14)");
    expect(root.style.getPropertyValue("--focus-ring")).toBe("#7c4dff");
    applyAccentColor("", root);
    expect(root.style.getPropertyValue("--accent")).toBe("");
    expect(root.style.getPropertyValue("--accent-soft")).toBe("");
    expect(root.style.getPropertyValue("--focus-ring")).toBe("");
  });
});
