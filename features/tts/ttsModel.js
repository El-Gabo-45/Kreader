/**
 * Modelo puro del TTS: preferencias persistidas, validación de velocidad,
 * resolución del motor efectivo y utilidades de texto seguro.
 */

import {
  TTS_CATALOG,
  TTS_DEFAULT_VOICE_ID,
  getDefaultTtsVoiceForLanguage,
  getTtsVoice,
} from "./ttsCatalog.js";

export const TTS_SETTINGS_KEY = "kreader-tts-settings-v1";
export const TTS_SPEED_MIN = 0.5;
export const TTS_SPEED_MAX = 2;
export const TTS_DEFAULT_SPEED = 1;
export const TTS_ENGINE_PREFERENCES = ["auto", "piper", "system"];

export function clampTtsSpeed(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return TTS_DEFAULT_SPEED;
  const clamped = Math.min(Math.max(numeric, TTS_SPEED_MIN), TTS_SPEED_MAX);
  return Math.round(clamped * 10) / 10;
}

export function normalizeTtsSettings(raw, { voices = TTS_CATALOG } = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const engine = TTS_ENGINE_PREFERENCES.includes(source.engine) ? source.engine : "auto";
  const voice = voices.find((item) => item.id === source.voiceId);
  const fallbackVoice =
    voices.find((item) => item.id === TTS_DEFAULT_VOICE_ID) || voices[0] || null;
  return {
    engine,
    speed: clampTtsSpeed(source.speed),
    voiceId: voice?.id || fallbackVoice?.id || TTS_DEFAULT_VOICE_ID,
    systemVoiceURI: typeof source.systemVoiceURI === "string" ? source.systemVoiceURI : "",
  };
}

export function loadTtsSettings(storage, options = {}) {
  if (!storage?.getItem) return normalizeTtsSettings(null, options);
  try {
    const raw = storage.getItem(TTS_SETTINGS_KEY);
    return normalizeTtsSettings(raw ? JSON.parse(raw) : null, options);
  } catch {
    return normalizeTtsSettings(null, options);
  }
}

export function saveTtsSettings(settings, storage) {
  if (!storage?.setItem) return;
  try {
    storage.setItem(TTS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // El almacenamiento puede estar lleno o bloqueado en modo privado.
  }
}

export function detectLocalTtsSupport(scope = globalThis) {
  const hasWorker = typeof scope?.Worker === "function";
  const hasWasm = typeof scope?.WebAssembly === "object" && scope.WebAssembly !== null;
  const AudioContextClass = scope?.AudioContext || scope?.webkitAudioContext;
  return Boolean(hasWorker && hasWasm && typeof AudioContextClass === "function");
}

export function resolveTtsEngineMode(
  preference,
  { localSupported = false, systemSupported = false } = {},
) {
  const selected = TTS_ENGINE_PREFERENCES.includes(preference) ? preference : "auto";
  if (selected === "system") return systemSupported ? "system" : null;
  if (selected === "piper") return localSupported ? "piper" : null;
  if (localSupported) return "piper";
  return systemSupported ? "system" : null;
}

export function formatSpeedLabel(speed) {
  return `${clampTtsSpeed(speed).toFixed(1)}×`;
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 MB";
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function selectPiperVoice(voiceId) {
  return getTtsVoice(voiceId) || getDefaultTtsVoiceForLanguage("es-ES");
}

/**
 * Elige la voz del sistema para un idioma. Si no hay coincidencia exacta,
 * prueba el idioma base (es-MX → es) y por último la primera voz disponible.
 */
export function pickSystemVoice(voices, { voiceURI = "", language = "" } = {}) {
  const list = Array.isArray(voices) ? voices : [];
  if (list.length === 0) return null;
  if (voiceURI) {
    const exact = list.find((voice) => voice.voiceURI === voiceURI);
    if (exact) return exact;
  }
  if (language) {
    const normalized = language.toLowerCase();
    const exactLanguage = list.find((voice) => (voice.lang || "").toLowerCase() === normalized);
    if (exactLanguage) return exactLanguage;
    const base = normalized.split("-")[0];
    const sameFamily = list.find(
      (voice) => (voice.lang || "").toLowerCase().split("-")[0] === base,
    );
    if (sameFamily) return sameFamily;
  }
  return list[0];
}

export function listSystemLanguages(voices) {
  const seen = new Map();
  for (const voice of Array.isArray(voices) ? voices : []) {
    const lang = voice.lang || "und";
    if (!seen.has(lang)) {
      seen.set(lang, { code: lang, label: formatLanguageLabel(lang) });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label, "es"));
}

export function formatLanguageLabel(lang) {
  try {
    const names = new Intl.DisplayNames(["es"], { type: "language" });
    const name = names.of(lang);
    if (name) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    // Intl.DisplayNames no está disponible en navegadores antiguos.
  }
  return lang;
}

export function sanitizeText(text) {
  return typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : "";
}
