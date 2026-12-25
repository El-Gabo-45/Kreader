import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  getLocaleMeta,
  normalizeLocale,
} from "../../../shared/i18n/locales.js";
import {
  LOCALE_CHANGED_EVENT,
  applyDocumentTranslations,
  applyLocale,
  getLocale,
  hasMessage,
  initI18n,
  onLocaleChanged,
  resetLocaleForTests,
  t,
  tCount,
} from "../../../shared/i18n/index.js";
import es from "../../../shared/i18n/messages/es.js";
import en from "../../../shared/i18n/messages/en.js";
import {
  APP_SETTINGS_KEY,
  SETTINGS_CHANGED_EVENT,
  loadAppSettings,
  updateAppSettings,
} from "../../../shared/storage/appSettings.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function placeholders(template) {
  return [...String(template).matchAll(/\{(\w+)\}/g)]
    .map((match) => match[1])
    .sort()
    .join(",");
}

describe("i18n", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    document.documentElement.lang = "es";
    resetLocaleForTests();
  });

  afterEach(() => {
    resetLocaleForTests();
    localStorage.clear();
    document.body.innerHTML = "";
    document.documentElement.lang = "es";
    vi.restoreAllMocks();
  });

  it("normaliza idiomas admitidos, regionales y desconocidos", () => {
    expect(DEFAULT_LOCALE).toBe("es");
    expect(SUPPORTED_LOCALES.map((locale) => locale.code)).toEqual(["es", "en"]);
    expect(normalizeLocale("")).toBe("es");
    expect(normalizeLocale(null)).toBe("es");
    expect(normalizeLocale("es-MX")).toBe("es");
    expect(normalizeLocale("EN_us")).toBe("en");
    expect(normalizeLocale("fr")).toBe("es");
    expect(getLocaleMeta("en").htmlLang).toBe("en");
    expect(getLocaleMeta("fr")).toMatchObject({ code: "es", htmlLang: "es" });
  });

  it("mantiene paridad de claves y marcadores entre español e inglés", () => {
    const esKeys = Object.keys(es).sort();
    const enKeys = Object.keys(en).sort();
    expect(esKeys).toEqual(enKeys);
    for (const key of esKeys) {
      expect(placeholders(es[key])).toBe(placeholders(en[key]));
    }
  });

  it("interpola parámetros y resuelve plurales en ambos idiomas", () => {
    expect(hasMessage("settings.title", "es")).toBe(true);
    expect(hasMessage("settings.title", "en")).toBe(true);
    expect(hasMessage("no.existe", "es")).toBe(false);
    expect(t("annotations.pageGroup", { page: 4 }, "es")).toBe("Página 4");
    expect(t("annotations.pageGroup", { page: 4 }, "en")).toBe("Page 4");
    expect(t("clave.inexistente", {}, "es")).toBe("clave.inexistente");
    expect(tCount("nav.pageCount", 1, {}, "es")).toBe("1 página");
    expect(tCount("nav.pageCount", 3, {}, "es")).toBe("3 páginas");
    expect(tCount("nav.pageCount", 1, {}, "en")).toBe("1 page");
    expect(tCount("nav.pageCount", 4, {}, "en")).toBe("4 pages");
    expect(tCount("clave.inexistente", 2, {}, "es")).toBe("clave.inexistente");
  });

  it("aplica el idioma al DOM, atributos, título y raíz", () => {
    document.body.innerHTML = `
      <span id="label" data-i18n="settings.title">Ajustes</span>
      <button id="button" data-i18n-aria-label="annotations.delete" data-i18n-title="common.untitled" aria-label="Viejo" title="Viejo"></button>
      <input id="input" data-i18n-placeholder="annotations.searchPlaceholder" placeholder="Viejo" />
      <img id="image" data-i18n-alt="library.bookDefault" alt="Viejo" />
    `;
    applyLocale("en", { persist: false, notify: false });
    expect(getLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.getElementById("label").textContent).toBe("Settings");
    expect(document.getElementById("button").getAttribute("aria-label")).toBe("Delete annotation");
    expect(document.getElementById("button").title).toBe("Untitled");
    expect(document.getElementById("input").getAttribute("placeholder")).toBe("Search annotations");
    expect(document.getElementById("image").getAttribute("alt")).toBe("Book");
    applyLocale("es", { persist: false, notify: false });
    expect(document.documentElement.lang).toBe("es");
    expect(document.getElementById("label").textContent).toBe("Ajustes");
  });

  it("traduce un subárbol concreto sin tocar el resto", () => {
    document.body.innerHTML = `
      <div id="left" data-i18n="settings.title">Ajustes</div>
      <div id="right"><span data-i18n="annotations.empty">Viejo</span></div>
    `;
    applyLocale("en", { persist: false, notify: false });
    document.getElementById("right").querySelector("span").textContent = "Viejo";
    applyDocumentTranslations(document.getElementById("right"));
    expect(document.querySelector("#right span").textContent).toBe(en["annotations.empty"]);
    expect(document.getElementById("left").textContent).toBe("Settings");
  });

  it("persiste el idioma en los ajustes y emite el evento de cambio", () => {
    const storage = createMemoryStorage();
    const listener = vi.fn();
    const unsubscribe = onLocaleChanged(listener);
    const events = [];
    document.addEventListener(LOCALE_CHANGED_EVENT, (event) => events.push(event.detail.locale));

    applyLocale("en", { persist: true, storage });
    expect(loadAppSettings(storage).locale).toBe("en");
    expect(JSON.parse(storage.getItem(APP_SETTINGS_KEY)).locale).toBe("en");
    expect(listener).toHaveBeenCalledWith("en");
    expect(events).toEqual(["en"]);

    applyLocale("pt-BR", { persist: true, storage });
    expect(loadAppSettings(storage).locale).toBe("es");
    expect(listener).toHaveBeenLastCalledWith("es");

    unsubscribe();
    applyLocale("en", { persist: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("initI18n lee el idioma persistido y escucha cambios de ajustes", () => {
    const storage = localStorage;
    storage.setItem(APP_SETTINGS_KEY, JSON.stringify({ locale: "en" }));
    document.body.innerHTML = `<span id="label" data-i18n="settings.title">Ajustes</span>`;
    expect(initI18n()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.getElementById("label").textContent).toBe("Settings");

    storage.setItem(APP_SETTINGS_KEY, JSON.stringify({ locale: "es" }));
    document.dispatchEvent(
      new CustomEvent(SETTINGS_CHANGED_EVENT, {
        detail: { settings: { ...loadAppSettings(storage), locale: "es" } },
      }),
    );
    expect(getLocale()).toBe("es");
    expect(document.documentElement.lang).toBe("es");
    expect(document.getElementById("label").textContent).toBe("Ajustes");
    expect(updateAppSettings({ locale: "en" }, { storage }).locale).toBe("en");
  });

  it("todas las claves data-i18n* de index.html existen en ambos catálogos", () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    const attributes = [
      "data-i18n",
      "data-i18n-aria-label",
      "data-i18n-title",
      "data-i18n-placeholder",
      "data-i18n-alt",
    ];
    const keys = new Set();
    for (const attribute of attributes) {
      for (const node of doc.querySelectorAll(`[${attribute}]`)) {
        keys.add(node.getAttribute(attribute));
      }
    }
    expect(keys.size).toBeGreaterThan(100);
    for (const key of keys) {
      expect(hasMessage(key, "es"), `falta ${key} en es`).toBe(true);
      expect(hasMessage(key, "en"), `falta ${key} en en`).toBe(true);
    }
  });

  it("index.html mantiene accesibilidad, semántica y Coloris local sin CDN", () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    expect(doc.documentElement.lang).toBe("es");
    expect(doc.querySelectorAll("h1")).toHaveLength(0);
    expect(doc.querySelectorAll("h2").length).toBeGreaterThan(0);
    expect(doc.querySelectorAll("button:not([type])")).toHaveLength(0);
    expect(doc.querySelectorAll('[style*="display"]')).toHaveLength(0);
    expect(doc.querySelector("#library-folder-input").hidden).toBe(true);
    expect(doc.querySelector("#library-files-input").hidden).toBe(true);
    expect(doc.querySelector("#settings-backup-file-input").hidden).toBe(true);
    expect(doc.querySelector("#dictionary-file-input").hidden).toBe(true);
    expect(doc.querySelector("#opds-catalog-file-input").hidden).toBe(true);
    expect(doc.querySelector("#settings-locale-select")).not.toBeNull();
    expect(INDEX_HTML).toContain('href="./vendor/coloris/coloris.min.css"');
    expect(INDEX_HTML).toContain('src="./vendor/coloris/coloris.min.js"');
    expect(INDEX_HTML).not.toContain("cdn.jsdelivr.net");
    expect(INDEX_HTML).not.toContain("unpkg.com");
    expect(INDEX_HTML).not.toMatch(/<script[^>]*\bdefer\b/i);
    expect(INDEX_HTML).toMatch(/<script type="module" src="\.\/main\.js"><\/script>/);
  });
});
