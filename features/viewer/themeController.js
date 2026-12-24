import {
  loadAppSettings,
  normalizeTheme,
  updateAppSettings,
} from "../../shared/storage/appSettings.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";

let activeTheme = null;

function applyDomTheme(isDark, elements) {
  const { btn, moon, sun } = elements;
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  document.body?.classList.toggle("dark-mode", isDark);

  if (moon) {
    moon.hidden = isDark;
    moon.style.display = "";
  }
  if (sun) {
    sun.hidden = !isDark;
    sun.style.display = "";
  }

  if (btn) {
    btn.setAttribute("aria-pressed", String(isDark));
    btn.setAttribute("aria-label", t(isDark ? "theme.lightAria" : "theme.darkAria"));
    btn.title = t(isDark ? "theme.lightTitle" : "theme.darkTitle");
  }
}

function systemPrefersDark() {
  try {
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

export function applyThemePreference(theme) {
  const normalized = normalizeTheme(theme);
  if (activeTheme?.api?.applyPreference) {
    activeTheme.api.applyPreference(normalized);
    return;
  }
  const btn = document.querySelector(".toolbar__button--themeswitch");
  const moon = document.querySelector("#moon") || btn?.querySelector('[data-icon="moon"]');
  const sun = document.querySelector("#sun") || btn?.querySelector('[data-icon="sun"]');
  const isDark = normalized === "dark" || (normalized === "system" && systemPrefersDark());
  applyDomTheme(isDark, { btn, moon, sun });
}

export function initTheme({ storage } = {}) {
  const btn = document.querySelector(".toolbar__button--themeswitch");
  if (activeTheme && activeTheme.btn === btn && (btn === null || btn.isConnected)) {
    return activeTheme.api;
  }
  activeTheme?.destroy?.();

  const moon = document.querySelector("#moon") || btn?.querySelector('[data-icon="moon"]');
  const sun = document.querySelector("#sun") || btn?.querySelector('[data-icon="sun"]');

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
  let currentTheme = normalizeTheme(loadAppSettings(storage).theme);
  let systemListenerAttached = false;
  let unsubscribeLocale = null;

  function currentIsDark() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  function refreshLocale() {
    applyDomTheme(currentIsDark(), { btn, moon, sun });
  }

  function applyTheme(isDark) {
    applyDomTheme(isDark, { btn, moon, sun });
  }

  function attachSystemListener() {
    if (systemListenerAttached) return;
    prefersDark.addEventListener?.("change", handleSystemChange);
    prefersDark.addListener?.(handleSystemChange);
    systemListenerAttached = true;
  }

  function detachSystemListener() {
    if (!systemListenerAttached) return;
    prefersDark.removeEventListener?.("change", handleSystemChange);
    prefersDark.removeListener?.(handleSystemChange);
    systemListenerAttached = false;
  }

  function handleSystemChange(e) {
    if (currentTheme !== "system") return;
    applyTheme(Boolean(e?.matches));
  }

  function applyPreference(theme) {
    currentTheme = normalizeTheme(theme);
    const isDark =
      currentTheme === "system" ? Boolean(prefersDark.matches) : currentTheme === "dark";
    applyTheme(isDark);
    if (currentTheme === "system") attachSystemListener();
    else detachSystemListener();
  }

  function onClick() {
    if (!btn) return;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const nextTheme = isDark ? "light" : "dark";
    applyPreference(nextTheme);
    updateAppSettings({ theme: nextTheme }, { storage });
  }

  applyPreference(currentTheme);
  btn?.addEventListener("click", onClick);
  unsubscribeLocale = onLocaleChanged(refreshLocale);

  const api = {
    applyPreference,
    destroy() {
      btn?.removeEventListener("click", onClick);
      detachSystemListener();
      unsubscribeLocale?.();
      unsubscribeLocale = null;
      if (activeTheme?.api === api) activeTheme = null;
    },
  };
  activeTheme = { btn, api };
  return api;
}
