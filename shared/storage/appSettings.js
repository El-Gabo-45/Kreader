/**
 * Preferencias persistentes de la aplicación (localStorage).
 * Guarda tema, color de acento, escala de PDF, tamaño de letra EPUB, idioma y
 * preferencia de sincronización local. Sin DOM obligatorio para poder probar
 * la lógica de forma aislada.
 */

import { DEFAULT_LOCALE, normalizeLocale } from "../i18n/locales.js";

export const APP_SETTINGS_KEY = "kreader:app-settings-v1";
export const SETTINGS_CHANGED_EVENT = "kreader:settings-changed";

export const PDF_SCALE_MIN = 0.5;
export const PDF_SCALE_MAX = 4;
export const PDF_SCALE_STEP = 0.25;
export const DEFAULT_PDF_SCALE = 1.5;

export const EPUB_FONT_SIZE_MIN = 50;
export const EPUB_FONT_SIZE_MAX = 300;
export const EPUB_FONT_SIZE_STEP = 10;
export const DEFAULT_EPUB_FONT_SIZE = 100;

export const LIBRARY_NAME_MAX_LENGTH = 80;
export const DEFAULT_LIBRARY_NAME = "";

export const THEME_VALUES = ["system", "light", "dark"];
export const DEFAULT_THEME = "system";
export const DEFAULT_ACCENT_COLOR = "";

export const ACCENT_PRESETS = [
  { name: "Azul", labelKey: "settings.accentPreset.blue", value: "#2f6feb" },
  { name: "Violeta", labelKey: "settings.accentPreset.purple", value: "#7c4dff" },
  { name: "Rosa", labelKey: "settings.accentPreset.pink", value: "#d94a7c" },
  { name: "Ámbar", labelKey: "settings.accentPreset.amber", value: "#c97a0a" },
  { name: "Verde", labelKey: "settings.accentPreset.green", value: "#1e8f62" },
  { name: "Turquesa", labelKey: "settings.accentPreset.teal", value: "#0f8b8d" },
  { name: "Rojo", labelKey: "settings.accentPreset.red", value: "#c94a3f" },
];

export const DEFAULT_APP_SETTINGS = Object.freeze({
  theme: DEFAULT_THEME,
  accentColor: DEFAULT_ACCENT_COLOR,
  pdfScale: DEFAULT_PDF_SCALE,
  epubFontSize: DEFAULT_EPUB_FONT_SIZE,
  syncEnabled: true,
  locale: DEFAULT_LOCALE,
  libraryName: DEFAULT_LIBRARY_NAME,
  dictionaryShortcut: "Shift",
  vocabularyEnabled: true,
});

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function normalizeHexColor(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const prefixed = raw.startsWith("#") ? raw : `#${raw}`;
  if (/^#[0-9a-fA-F]{3}$/.test(prefixed)) {
    const expanded = prefixed
      .slice(1)
      .split("")
      .map((char) => char + char)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(prefixed)) return prefixed.toLowerCase();
  return "";
}

export function normalizeAccentColor(value) {
  // Un color vacío significa "usar el acento predeterminado del tema".
  if (value == null || value === "") return "";
  return normalizeHexColor(value);
}

export function clampPdfScale(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_PDF_SCALE;
  const clamped = Math.min(Math.max(numeric, PDF_SCALE_MIN), PDF_SCALE_MAX);
  const stepped = Math.round(clamped / PDF_SCALE_STEP) * PDF_SCALE_STEP;
  return Math.round(Math.min(Math.max(stepped, PDF_SCALE_MIN), PDF_SCALE_MAX) * 100) / 100;
}

export function clampEpubFontSize(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_EPUB_FONT_SIZE;
  const clamped = Math.min(Math.max(numeric, EPUB_FONT_SIZE_MIN), EPUB_FONT_SIZE_MAX);
  const stepped = Math.round(clamped / EPUB_FONT_SIZE_STEP) * EPUB_FONT_SIZE_STEP;
  return Math.min(Math.max(stepped, EPUB_FONT_SIZE_MIN), EPUB_FONT_SIZE_MAX);
}

export function normalizeLibraryName(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIBRARY_NAME_MAX_LENGTH)
    .trim();
}

export function normalizeTheme(value) {
  const theme = String(value ?? "").toLowerCase();
  return THEME_VALUES.includes(theme) ? theme : DEFAULT_THEME;
}

export function normalizeAppSettings(raw) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    theme: normalizeTheme(source.theme),
    accentColor: normalizeAccentColor(source.accentColor),
    pdfScale: clampPdfScale(source.pdfScale),
    epubFontSize: clampEpubFontSize(source.epubFontSize),
    syncEnabled: source.syncEnabled === undefined ? true : Boolean(source.syncEnabled),
    locale: normalizeLocale(source.locale),
    libraryName: normalizeLibraryName(source.libraryName),
    dictionaryShortcut:
      typeof source.dictionaryShortcut === "string"
        ? source.dictionaryShortcut.slice(0, 40)
        : "Shift",
    vocabularyEnabled: source.vocabularyEnabled !== false,
  };
}

export function loadAppSettings(storage = getDefaultStorage()) {
  if (!storage) return { ...DEFAULT_APP_SETTINGS };
  try {
    const raw = storage.getItem(APP_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    return normalizeAppSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(settings, storage = getDefaultStorage()) {
  const normalized = normalizeAppSettings(settings);
  if (storage) {
    try {
      storage.setItem(APP_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
      // localStorage puede estar lleno o deshabilitado; no debe romper la app.
    }
  }
  return normalized;
}

export function dispatchSettingsChanged(settings, detail = {}) {
  const normalized = normalizeAppSettings(settings);
  if (typeof document === "undefined" || typeof CustomEvent !== "function") return normalized;
  try {
    document.dispatchEvent(
      new CustomEvent(SETTINGS_CHANGED_EVENT, {
        detail: { settings: normalized, ...detail },
      }),
    );
  } catch {
    // El evento es una ayuda de UI; nunca debe interrumpir la persistencia.
  }
  return normalized;
}

export function updateAppSettings(
  patch = {},
  { storage = getDefaultStorage(), source = "local", notify = true } = {},
) {
  const previous = loadAppSettings(storage);
  const safePatch = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const next = saveAppSettings({ ...previous, ...safePatch }, storage);
  if (notify) dispatchSettingsChanged(next, { patch: { ...safePatch }, source });
  return next;
}

export function hexToRgba(hex, alpha = 1) {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return "";
  const value = normalized.slice(1);
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  const safeAlpha = Number.isFinite(Number(alpha)) ? Math.min(Math.max(Number(alpha), 0), 1) : 1;
  return `rgba(${red}, ${green}, ${blue}, ${safeAlpha})`;
}

export function getAccentVariables(accentColor) {
  const color = normalizeAccentColor(accentColor);
  if (!color) return null;
  return {
    "--accent": color,
    "--accent-soft": hexToRgba(color, 0.14),
    "--focus-ring": color,
  };
}

export function applyAccentColor(
  accentColor,
  root = typeof document !== "undefined" ? document.documentElement : null,
) {
  if (!root?.style) return;
  const variables = getAccentVariables(accentColor);
  if (!variables) {
    for (const name of ["--accent", "--accent-soft", "--focus-ring"]) {
      root.style.removeProperty(name);
    }
    return;
  }
  for (const [name, value] of Object.entries(variables)) {
    root.style.setProperty(name, value);
  }
}
