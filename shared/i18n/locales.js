/**
 * Metadatos de idiomas soportados por la interfaz. Este módulo es puro
 * (sin DOM ni acceso a almacenamiento) para poder importarlo desde
 * appSettings sin crear dependencias circulares.
 */

export const DEFAULT_LOCALE = "es";

export const SUPPORTED_LOCALES = Object.freeze([
  Object.freeze({ code: "es", label: "Español", htmlLang: "es" }),
  Object.freeze({ code: "en", label: "English", htmlLang: "en" }),
]);

export const LOCALE_CODES = Object.freeze(SUPPORTED_LOCALES.map((locale) => locale.code));

export function normalizeLocale(value) {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!raw) return DEFAULT_LOCALE;
  const primary = raw.split(/[-_]/)[0];
  return LOCALE_CODES.includes(primary) ? primary : DEFAULT_LOCALE;
}

export function getLocaleMeta(value) {
  const code = normalizeLocale(value);
  return SUPPORTED_LOCALES.find((locale) => locale.code === code) ?? SUPPORTED_LOCALES[0];
}
