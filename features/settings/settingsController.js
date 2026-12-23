/**
 * Controlador del panel de ajustes: tema, color de acento, zoom PDF, tamaño
 * de letra EPUB, copias de seguridad locales y sincronización entre pestañas.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import {
  ACCENT_PRESETS,
  EPUB_FONT_SIZE_MAX,
  EPUB_FONT_SIZE_MIN,
  EPUB_FONT_SIZE_STEP,
  PDF_SCALE_MAX,
  PDF_SCALE_MIN,
  PDF_SCALE_STEP,
  SETTINGS_CHANGED_EVENT,
  applyAccentColor,
  clampEpubFontSize,
  clampPdfScale,
  dispatchSettingsChanged,
  loadAppSettings,
  normalizeAccentColor,
  normalizeAppSettings,
  saveAppSettings,
  updateAppSettings,
} from "../../shared/storage/appSettings.js";
import {
  downloadTextFile,
  exportBackup,
  importBackup,
  makeBackupFileName,
  readFileText,
  serializeBackup,
} from "../../shared/storage/backupManager.js";
import { createLocalSettingsSync } from "../../shared/storage/localSettingsSync.js";

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function formatScale(scale) {
  return `${Number(scale).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}×`;
}

function formatSyncTime(timestamp) {
  if (!Number.isFinite(Number(timestamp)) || Number(timestamp) <= 0) return "";
  try {
    return new Intl.DateTimeFormat("es", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

export function createSettingsController({
  root,
  toggleButton = document.querySelector(".toolbar__button--settings"),
  storage = getDefaultStorage(),
  adapter = {},
  sync = null,
  exportBackup: exportBackupFn = exportBackup,
  importBackup: importBackupFn = importBackup,
  downloadBackup: downloadBackupFn = downloadTextFile,
  readBackupFile: readBackupFileFn = readFileText,
  now = () => Date.now(),
} = {}) {
  if (!root) throw new Error("Los ajustes necesitan un contenedor");

  const byId = (id) => root.querySelector(`#${id}`) || document.getElementById(id);
  const elements = {
    close: byId("settings-close"),
    themeSelect: byId("settings-theme-select"),
    accentSwatches: byId("settings-accent-swatches"),
    accentInput: byId("settings-accent-input"),
    accentReset: byId("settings-accent-reset"),
    pdfScale: byId("settings-pdf-scale"),
    pdfScaleOutput: byId("settings-pdf-scale-output"),
    epubFont: byId("settings-epub-font"),
    epubFontOutput: byId("settings-epub-font-output"),
    backupExport: byId("settings-backup-export"),
    backupImportBtn: byId("settings-backup-import-btn"),
    backupFileInput: byId("settings-backup-file-input"),
    backupStatus: byId("settings-backup-status"),
    syncEnabled: byId("settings-sync-enabled"),
    syncNow: byId("settings-sync-now"),
    syncStatus: byId("settings-sync-status"),
  };

  const state = {
    open: false,
    settings: loadAppSettings(storage),
    lastSyncAt: 0,
  };

  let destroyed = false;
  let swatchButtons = [];
  let ownSync = false;

  function refreshIcons() {
    try {
      Promise.resolve(applyIcons(root)).catch(() => {});
    } catch {
      // Los iconos son decorativos.
    }
  }

  function setBackupStatus(type, text) {
    const node = elements.backupStatus;
    if (!node) return;
    if (!text) {
      node.hidden = true;
      node.textContent = "";
      node.dataset.type = "";
      return;
    }
    node.hidden = false;
    node.textContent = text;
    node.dataset.type = type || "info";
  }

  function setSyncStatus(text, type = "info") {
    const node = elements.syncStatus;
    if (!node) return;
    node.textContent = text || "";
    node.dataset.type = type;
  }

  function updateSyncStatusText(meta = {}) {
    if (state.settings.syncEnabled === false) {
      setSyncStatus("Sincronización local desactivada.", "muted");
      return;
    }
    if (meta.source === "manual") {
      setSyncStatus("Sincronización local completada.", "success");
      return;
    }
    const time = formatSyncTime(meta.at);
    setSyncStatus(
      time
        ? `Sincronización local activa. Última actualización: ${time}.`
        : "Sincronización local activa.",
      "success",
    );
  }

  function createSwatches() {
    if (!elements.accentSwatches) return;
    elements.accentSwatches.replaceChildren();
    swatchButtons = ACCENT_PRESETS.map((preset) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "settings-swatch";
      button.dataset.accent = preset.value;
      button.style.setProperty("--swatch-color", preset.value);
      button.setAttribute("aria-label", `Color de acento ${preset.name}`);
      button.title = preset.name;
      button.addEventListener("click", () => {
        updateAppSettings({ accentColor: preset.value }, { storage, source: "local" });
      });
      elements.accentSwatches.appendChild(button);
      return button;
    });
  }

  function renderControls(settings = state.settings) {
    state.settings = normalizeAppSettings(settings);
    if (elements.themeSelect) elements.themeSelect.value = state.settings.theme;
    if (elements.accentInput) {
      elements.accentInput.value = state.settings.accentColor || "#2f6feb";
    }
    for (const button of swatchButtons) {
      const active = button.dataset.accent === state.settings.accentColor;
      button.setAttribute("aria-pressed", active ? "true" : "false");
      button.classList.toggle("settings-swatch--active", active);
    }
    if (elements.accentReset) {
      const isDefault = !state.settings.accentColor;
      elements.accentReset.setAttribute("aria-pressed", isDefault ? "true" : "false");
      elements.accentReset.classList.toggle("settings-button--active", isDefault);
    }
    if (elements.pdfScale) elements.pdfScale.value = String(state.settings.pdfScale);
    if (elements.pdfScaleOutput) {
      elements.pdfScaleOutput.textContent = formatScale(state.settings.pdfScale);
    }
    if (elements.epubFont) elements.epubFont.value = String(state.settings.epubFontSize);
    if (elements.epubFontOutput) {
      elements.epubFontOutput.textContent = `${state.settings.epubFontSize} %`;
    }
    if (elements.syncEnabled) {
      elements.syncEnabled.checked = state.settings.syncEnabled !== false;
    }
  }

  function applyAppearance(settings, { patch = null, initial = false } = {}) {
    state.settings = normalizeAppSettings(settings);
    const has = (key) => !patch || Object.prototype.hasOwnProperty.call(patch, key);
    try {
      adapter.applyAccent?.(state.settings.accentColor);
    } catch (error) {
      console.warn("No se pudo aplicar el color de acento:", error);
    }
    if (has("theme")) {
      try {
        adapter.applyTheme?.(state.settings.theme);
      } catch (error) {
        console.warn("No se pudo aplicar el tema:", error);
      }
    }
    if (initial) return;

    if (has("pdfScale")) {
      const current = adapter.getPdfScale?.();
      if (typeof current !== "number" || Math.abs(current - state.settings.pdfScale) > 1e-9) {
        try {
          adapter.applyPdfScale?.(state.settings.pdfScale);
        } catch (error) {
          console.warn("No se pudo aplicar el zoom del PDF:", error);
        }
      }
    }
    if (has("epubFontSize")) {
      const current = adapter.getEpubFontSize?.();
      if (typeof current !== "number" || Math.abs(current - state.settings.epubFontSize) > 1e-9) {
        try {
          adapter.applyEpubFontSize?.(state.settings.epubFontSize);
        } catch (error) {
          console.warn("No se pudo aplicar el tamaño de texto EPUB:", error);
        }
      }
    }
  }

  function applyIncomingSettings(rawSettings, meta = {}) {
    const settings = normalizeAppSettings(rawSettings);
    saveAppSettings(settings, storage);
    state.settings = settings;
    state.lastSyncAt = Number(meta.at) || now();
    dispatchSettingsChanged(settings, {
      source: meta.source || "sync",
      patch: { ...settings },
    });
    updateSyncStatusText(meta);
    return settings;
  }

  if (!sync) {
    sync = createLocalSettingsSync({
      storage,
      onRemoteSettings: (settings, meta) => applyIncomingSettings(settings, meta),
      onStatus: (status) => {
        if (!status?.ok) return;
        state.lastSyncAt = Number(status.at) || now();
      },
    });
    ownSync = true;
  }

  function onSettingsChanged(event) {
    if (destroyed) return;
    const detail = event?.detail || {};
    const settings = normalizeAppSettings(detail.settings ?? loadAppSettings(storage));
    const patch =
      detail.patch && typeof detail.patch === "object" && !Array.isArray(detail.patch)
        ? detail.patch
        : null;
    const source = detail.source || "local";
    renderControls(settings);
    applyAppearance(settings, { patch, initial: false });
    if (source === "local" || source === "import") {
      sync?.broadcast?.(settings);
    }
    if (source === "sync" || source === "import") {
      updateSyncStatusText({ source, at: state.lastSyncAt || now() });
    }
  }

  function open({ focus = false } = {}) {
    if (state.open) return;
    state.open = true;
    root.hidden = false;
    toggleButton?.setAttribute("aria-expanded", "true");
    toggleButton?.classList.add("toolbar__button--active");
    renderControls(loadAppSettings(storage));
    refreshIcons();
    if (focus && elements.close) {
      try {
        elements.close.focus();
      } catch {
        // ignorar
      }
    }
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    root.hidden = true;
    toggleButton?.setAttribute("aria-expanded", "false");
    toggleButton?.classList.remove("toolbar__button--active");
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  function onToggleClick(event) {
    event?.stopPropagation?.();
    toggle();
  }

  function onDocumentKeyDown(event) {
    if (event.key !== "Escape" || !state.open) return;
    event.stopPropagation?.();
    close();
  }

  function onDocumentClick(event) {
    if (!state.open) return;
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    if (root.contains(target) || toggleButton?.contains?.(target)) return;
    close();
  }

  function onThemeChange() {
    updateAppSettings(
      { theme: elements.themeSelect?.value || "system" },
      { storage, source: "local" },
    );
  }

  function onAccentInput() {
    const color = normalizeAccentColor(elements.accentInput?.value);
    if (!color) return;
    updateAppSettings({ accentColor: color }, { storage, source: "local" });
  }

  function onAccentReset() {
    updateAppSettings({ accentColor: "" }, { storage, source: "local" });
  }

  function onPdfScaleInput() {
    const scale = clampPdfScale(elements.pdfScale?.value);
    if (elements.pdfScaleOutput) elements.pdfScaleOutput.textContent = formatScale(scale);
    updateAppSettings({ pdfScale: scale }, { storage, source: "local" });
  }

  function onEpubFontInput() {
    const size = clampEpubFontSize(elements.epubFont?.value);
    if (elements.epubFontOutput) elements.epubFontOutput.textContent = `${size} %`;
    updateAppSettings({ epubFontSize: size }, { storage, source: "local" });
  }

  function onSyncEnabledChange() {
    const enabled = Boolean(elements.syncEnabled?.checked);
    updateAppSettings({ syncEnabled: enabled }, { storage, source: "local" });
    updateSyncStatusText({ source: "manual", at: now() });
    if (enabled) setSyncStatus("Sincronización local activada.", "success");
    else setSyncStatus("Sincronización local desactivada.", "muted");
  }

  function onSyncNow() {
    try {
      const result = sync?.syncNow?.();
      if (result?.catch) {
        result.catch((error) => {
          setSyncStatus(error?.message || "No se pudo sincronizar.", "error");
        });
      } else {
        updateSyncStatusText({ source: "manual", at: now() });
      }
    } catch (error) {
      setSyncStatus(error?.message || "No se pudo sincronizar.", "error");
    }
  }

  function onBackupExport() {
    try {
      const snapshot = exportBackupFn({ storage, now: () => now() });
      const fileName = makeBackupFileName(now());
      downloadBackupFn(serializeBackup(snapshot), fileName);
      const count = Object.keys(snapshot?.entries || {}).length;
      setBackupStatus(
        "success",
        `Copia exportada (${count} ${count === 1 ? "elemento" : "elementos"}).`,
      );
    } catch (error) {
      setBackupStatus("error", error?.message || "No se pudo exportar la copia.");
    }
  }

  async function onBackupFileSelected() {
    const file = elements.backupFileInput?.files?.[0];
    if (!file) return;
    try {
      const text = await readBackupFileFn(file);
      const result = importBackupFn(text, { storage, merge: true });
      const settings = loadAppSettings(storage);
      setBackupStatus(
        "success",
        `Copia restaurada: ${result.restored} ${result.restored === 1 ? "elemento" : "elementos"}${
          result.skipped ? ` (${result.skipped} omitidos)` : ""
        }.`,
      );
      dispatchSettingsChanged(settings, { source: "import", patch: { ...settings } });
    } catch (error) {
      setBackupStatus("error", error?.message || "No se pudo importar la copia.");
    } finally {
      if (elements.backupFileInput) elements.backupFileInput.value = "";
    }
  }

  function onCloseClick() {
    close();
  }

  function onBackupImportClick() {
    elements.backupFileInput?.click();
  }

  function onBackupFileChange() {
    void onBackupFileSelected();
  }

  elements.close?.addEventListener("click", onCloseClick);
  toggleButton?.addEventListener("click", onToggleClick);
  elements.themeSelect?.addEventListener("change", onThemeChange);
  elements.accentInput?.addEventListener("input", onAccentInput);
  elements.accentInput?.addEventListener("change", onAccentInput);
  elements.accentReset?.addEventListener("click", onAccentReset);
  elements.pdfScale?.addEventListener("input", onPdfScaleInput);
  elements.epubFont?.addEventListener("input", onEpubFontInput);
  elements.backupExport?.addEventListener("click", onBackupExport);
  elements.backupImportBtn?.addEventListener("click", onBackupImportClick);
  elements.backupFileInput?.addEventListener("change", onBackupFileChange);
  elements.syncEnabled?.addEventListener("change", onSyncEnabledChange);
  elements.syncNow?.addEventListener("click", onSyncNow);
  document.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
  document.addEventListener("keydown", onDocumentKeyDown, true);
  document.addEventListener("click", onDocumentClick);

  // Valores iniciales de los sliders (los atributos del HTML ya son correctos).
  if (elements.pdfScale) {
    elements.pdfScale.min = String(PDF_SCALE_MIN);
    elements.pdfScale.max = String(PDF_SCALE_MAX);
    elements.pdfScale.step = String(PDF_SCALE_STEP);
  }
  if (elements.epubFont) {
    elements.epubFont.min = String(EPUB_FONT_SIZE_MIN);
    elements.epubFont.max = String(EPUB_FONT_SIZE_MAX);
    elements.epubFont.step = String(EPUB_FONT_SIZE_STEP);
  }
  createSwatches();
  refreshIcons();
  renderControls(state.settings);
  applyAppearance(state.settings, { initial: true });
  updateSyncStatusText({});

  return {
    open,
    close,
    toggle,
    refresh: () => renderControls(loadAppSettings(storage)),
    applyRemoteSettings: (settings, meta = {}) => applyIncomingSettings(settings, meta),
    getState: () => ({ ...state, settings: { ...state.settings } }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      elements.close?.removeEventListener("click", onCloseClick);
      toggleButton?.removeEventListener("click", onToggleClick);
      elements.themeSelect?.removeEventListener("change", onThemeChange);
      elements.accentInput?.removeEventListener("input", onAccentInput);
      elements.accentInput?.removeEventListener("change", onAccentInput);
      elements.accentReset?.removeEventListener("click", onAccentReset);
      elements.pdfScale?.removeEventListener("input", onPdfScaleInput);
      elements.epubFont?.removeEventListener("input", onEpubFontInput);
      elements.backupExport?.removeEventListener("click", onBackupExport);
      elements.backupImportBtn?.removeEventListener("click", onBackupImportClick);
      elements.backupFileInput?.removeEventListener("change", onBackupFileChange);
      elements.syncEnabled?.removeEventListener("change", onSyncEnabledChange);
      elements.syncNow?.removeEventListener("click", onSyncNow);
      document.removeEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      document.removeEventListener("click", onDocumentClick);
      if (ownSync) sync?.destroy?.();
    },
  };
}
