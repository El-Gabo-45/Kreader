/**
 * Capa de internacionalización de Kreader.
 *
 * - Catálogos planos por idioma en `messages/<locale>.js`.
 * - Español como idioma de respaldo y predeterminado.
 * - Interpolación con `{nombre}` y plurales con `Intl.PluralRules`.
 * - Traducción declarativa del DOM mediante atributos `data-i18n*`.
 */

import {
  SETTINGS_CHANGED_EVENT,
  loadAppSettings,
  updateAppSettings,
} from "../storage/appSettings.js";
import { DEFAULT_LOCALE, getLocaleMeta, normalizeLocale } from "./locales.js";
import es from "./messages/es.js";
import en from "./messages/en.js";

export const LOCALE_CHANGED_EVENT = "kreader:locale-changed";

const MESSAGES = { es, en };

let activeLocale = null;
let settingsListenerBound = false;

function readStoredLocale() {
  try {
    return normalizeLocale(loadAppSettings().locale);
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function getLocale() {
  return normalizeLocale(activeLocale ?? readStoredLocale());
}

function lookup(key, locale) {
  const catalog = MESSAGES[locale] || MESSAGES[DEFAULT_LOCALE];
  if (Object.prototype.hasOwnProperty.call(catalog, key)) return catalog[key];
  const fallback = MESSAGES[DEFAULT_LOCALE];
  if (Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
  return undefined;
}

export function hasMessage(key, locale = getLocale()) {
  const code = normalizeLocale(locale);
  return lookup(key, code) !== undefined;
}

function interpolate(template, params) {
  if (!params || typeof params !== "object") return template;
  return String(template).replace(/\{(\w+)\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return match;
    const value = params[name];
    return value === null || value === undefined ? "" : String(value);
  });
}

export function t(key, params = {}, locale = getLocale()) {
  const code = normalizeLocale(locale);
  const template = lookup(key, code);
  if (template === undefined) {
    if (typeof console !== "undefined" && params?.__warnMissing) {
      console.warn(`[i18n] Falta la traducción de «${key}» (${code})`);
    }
    return String(key);
  }
  return interpolate(template, params);
}

function getPluralSuffix(count, locale) {
  try {
    const rules = new Intl.PluralRules(normalizeLocale(locale));
    const category = rules.select(Number(count));
    return category === "one" ? "one" : "other";
  } catch {
    return Number(count) === 1 ? "one" : "other";
  }
}

/**
 * Traduce una clave con variantes `.one` y `.other` según el plural.
 * Si no existe la variante se intenta la clave base.
 */
export function tCount(key, count, params = {}, locale = getLocale()) {
  const code = normalizeLocale(locale);
  const suffix = getPluralSuffix(count, code);
  const candidates = [`${key}.${suffix}`, `${key}.other`, `${key}.one`, key];
  let template;
  for (const candidate of candidates) {
    template = lookup(candidate, code);
    if (template !== undefined) break;
  }
  if (template === undefined) return String(key);
  const numeric = Number(count);
  const safeCount = Number.isFinite(numeric) ? numeric : 0;
  return interpolate(template, { count: safeCount, ...params });
}

const ATTRIBUTE_BINDINGS = [
  ["data-i18n-aria-label", "aria-label"],
  ["data-i18n-title", "title"],
  ["data-i18n-placeholder", "placeholder"],
  ["data-i18n-alt", "alt"],
];

function collectTranslatedElements(root) {
  const nodes = [];
  if (root?.nodeType === 1 && root.matches?.("[data-i18n]")) nodes.push(root);
  if (typeof root?.querySelectorAll === "function") {
    nodes.push(...root.querySelectorAll("[data-i18n]"));
  }
  return nodes;
}

export function applyDocumentTranslations(
  root = typeof document !== "undefined" ? document : null,
) {
  if (!root) return;
  const locale = getLocale();

  for (const element of collectTranslatedElements(root)) {
    const key = element.getAttribute("data-i18n");
    if (!key) continue;
    element.textContent = t(key, {}, locale);
  }

  const doc = root.nodeType === 9 ? root : root.ownerDocument;
  for (const [dataAttribute, targetAttribute] of ATTRIBUTE_BINDINGS) {
    const selector = `[${dataAttribute}]`;
    const elements = [];
    if (root?.nodeType === 1 && root.matches?.(selector)) elements.push(root);
    if (typeof root?.querySelectorAll === "function") {
      elements.push(...root.querySelectorAll(selector));
    }
    for (const element of elements) {
      const key = element.getAttribute(dataAttribute);
      if (!key) continue;
      element.setAttribute(targetAttribute, t(key, {}, locale));
    }
  }

  if (doc?.documentElement) {
    doc.documentElement.lang = getLocaleMeta(locale).htmlLang;
  }
}

function notifyLocaleChanged(locale) {
  if (typeof document === "undefined" || typeof CustomEvent !== "function") return;
  try {
    document.dispatchEvent(
      new CustomEvent(LOCALE_CHANGED_EVENT, {
        detail: { locale },
      }),
    );
  } catch {
    // El evento es solo una ayuda de UI.
  }
}

export function applyLocale(locale, { persist = false, notify = true, storage } = {}) {
  const next = normalizeLocale(locale);
  activeLocale = next;
  if (persist) {
    const current = normalizeLocale(loadAppSettings(storage).locale);
    if (current !== next) {
      updateAppSettings({ locale: next }, { source: "local", storage });
    }
  }
  if (typeof document !== "undefined") {
    applyDocumentTranslations(document);
  }
  if (notify) notifyLocaleChanged(next);
  return next;
}

export function setLocale(locale, options = {}) {
  return applyLocale(locale, {
    persist: options.persist !== false,
    notify: options.notify !== false,
  });
}

function bindSettingsListener() {
  if (settingsListenerBound || typeof document === "undefined") return;
  settingsListenerBound = true;
  document.addEventListener(SETTINGS_CHANGED_EVENT, (event) => {
    const raw = event?.detail?.settings?.locale;
    if (raw === undefined) return;
    const next = normalizeLocale(raw);
    if (next !== getLocale()) applyLocale(next, { persist: false });
  });
}

export function initI18n() {
  activeLocale = readStoredLocale();
  bindSettingsListener();
  if (typeof document !== "undefined") applyDocumentTranslations(document);
  return activeLocale;
}

export function onLocaleChanged(listener) {
  if (typeof document === "undefined") return () => {};
  const handler = (event) => listener(normalizeLocale(event?.detail?.locale));
  document.addEventListener(LOCALE_CHANGED_EVENT, handler);
  return () => document.removeEventListener(LOCALE_CHANGED_EVENT, handler);
}

export function resetLocaleForTests() {
  activeLocale = null;
}

export { DEFAULT_LOCALE } from "./locales.js";
export { SUPPORTED_LOCALES, normalizeLocale, getLocaleMeta } from "./locales.js";
