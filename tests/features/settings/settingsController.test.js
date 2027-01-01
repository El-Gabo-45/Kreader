import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSettingsController } from "../../../features/settings/settingsController.js";
import {
  APP_SETTINGS_KEY,
  loadAppSettings,
  saveAppSettings,
} from "../../../shared/storage/appSettings.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  };
}

function mountDom() {
  const parsed = new DOMParser().parseFromString(INDEX_HTML, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  return {
    root: document.getElementById("settings-panel"),
    toggle: document.querySelector(".toolbar__button--settings"),
  };
}

describe("settingsController", () => {
  let dom;
  let storage;
  let controller;
  let adapter;
  let sync;

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => ({ ok: true, text: async () => `<svg data-src="${url}"></svg>` })),
    );
    dom = mountDom();
    storage = createMemoryStorage();
    adapter = {
      applyAccent: vi.fn(),
      applyTheme: vi.fn(),
      getPdfScale: vi.fn(() => 1.5),
      applyPdfScale: vi.fn(),
      getEpubFontSize: vi.fn(() => 100),
      applyEpubFontSize: vi.fn(),
    };
    sync = {
      broadcast: vi.fn(),
      syncNow: vi.fn(() => loadAppSettings(storage)),
      destroy: vi.fn(),
    };
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function create(overrides = {}) {
    controller = createSettingsController({
      root: dom.root,
      toggleButton: dom.toggle,
      storage,
      adapter,
      sync,
      now: () => 1234,
      ...overrides,
    });
    return controller;
  }

  it("abre y cierra el panel y aplica apariencia inicial", () => {
    create();
    expect(adapter.applyAccent).toHaveBeenCalledWith("");
    expect(adapter.applyTheme).toHaveBeenCalledWith("system");
    expect(dom.root.hidden).toBe(true);
    dom.toggle.click();
    expect(dom.root.hidden).toBe(false);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");
    expect(dom.root.querySelectorAll(".settings-swatch")).toHaveLength(7);
    dom.root.querySelector("#settings-close").click();
    expect(dom.root.hidden).toBe(true);
    dom.toggle.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(dom.root.hidden).toBe(true);
  });

  it("persiste tema, color de acento, zoom PDF y tamaño EPUB y los aplica", () => {
    create();

    const themeSelect = dom.root.querySelector("#settings-theme-select");
    themeSelect.value = "dark";
    themeSelect.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).theme).toBe("dark");
    expect(adapter.applyTheme).toHaveBeenLastCalledWith("dark");
    expect(sync.broadcast).toHaveBeenCalled();

    const swatch = dom.root.querySelectorAll(".settings-swatch")[1];
    swatch.click();
    expect(loadAppSettings(storage).accentColor).toBe(swatch.dataset.accent);
    expect(adapter.applyAccent).toHaveBeenLastCalledWith(swatch.dataset.accent);
    expect(swatch.getAttribute("aria-pressed")).toBe("true");

    const accentInput = dom.root.querySelector("#settings-accent-input");
    accentInput.value = "#123456";
    accentInput.dispatchEvent(new Event("input"));
    expect(loadAppSettings(storage).accentColor).toBe("#123456");
    dom.root.querySelector("#settings-accent-reset").click();
    expect(loadAppSettings(storage).accentColor).toBe("");
    expect(dom.root.querySelector("#settings-accent-reset").getAttribute("aria-pressed")).toBe(
      "true",
    );

    const pdfScale = dom.root.querySelector("#settings-pdf-scale");
    pdfScale.value = "2";
    pdfScale.dispatchEvent(new Event("input"));
    expect(loadAppSettings(storage).pdfScale).toBe(2);
    expect(adapter.applyPdfScale).toHaveBeenCalledWith(2);
    expect(dom.root.querySelector("#settings-pdf-scale-output").textContent).toBe("2×");

    const epubFont = dom.root.querySelector("#settings-epub-font");
    epubFont.value = "140";
    epubFont.dispatchEvent(new Event("input"));
    expect(loadAppSettings(storage).epubFontSize).toBe(140);
    expect(adapter.applyEpubFontSize).toHaveBeenCalledWith(140);
    expect(dom.root.querySelector("#settings-epub-font-output").textContent).toBe("140 %");
  });

  it("exporta e importa copias locales de seguridad", async () => {
    const exportBackup = vi.fn(() => ({
      format: "kreader-backup",
      version: 1,
      exportedAt: 1234,
      entries: { "kreader:app-settings-v1": "{}", "kreader:progress:x": "{}" },
    }));
    const downloadBackup = vi.fn();
    const importBackup = vi.fn((text, options) => {
      expect(options.storage).toBe(storage);
      options.storage.setItem(
        APP_SETTINGS_KEY,
        JSON.stringify({ theme: "dark", accentColor: "#1e8f62", pdfScale: 2.5, epubFontSize: 130 }),
      );
      return { restored: 3, skipped: 0, settings: loadAppSettings(storage) };
    });
    const exportTime = new Date(2026, 0, 2, 3, 4, 5).getTime();
    create({
      exportBackup,
      downloadBackup,
      importBackup,
      readBackupFile: vi.fn(async () => '{"format":"kreader-backup"}'),
      now: () => exportTime,
    });

    dom.root.querySelector("#settings-backup-export").click();
    expect(exportBackup).toHaveBeenCalledTimes(1);
    expect(downloadBackup).toHaveBeenCalledWith(
      expect.stringContaining('"kreader-backup"'),
      "kreader-backup-20260102-030405.json",
    );
    expect(dom.root.querySelector("#settings-backup-status").textContent).toContain(
      "Copia exportada (2 elementos)",
    );

    const fileInput = dom.root.querySelector("#settings-backup-file-input");
    Object.defineProperty(fileInput, "files", {
      value: [{ name: "backup.json" }],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event("change"));
    await flush();
    expect(importBackup).toHaveBeenCalledWith('{"format":"kreader-backup"}', {
      storage,
      merge: true,
    });
    expect(dom.root.querySelector("#settings-backup-status").textContent).toContain(
      "Copia restaurada: 3 elementos",
    );
    expect(loadAppSettings(storage)).toMatchObject({
      theme: "dark",
      accentColor: "#1e8f62",
      pdfScale: 2.5,
      epubFontSize: 130,
    });
    expect(adapter.applyTheme).toHaveBeenLastCalledWith("dark");
    expect(adapter.applyPdfScale).toHaveBeenLastCalledWith(2.5);
    expect(adapter.applyEpubFontSize).toHaveBeenLastCalledWith(130);
    expect(fileInput.value).toBe("");
  });

  it("muestra errores claros al exportar o importar copias inválidas", async () => {
    create({
      exportBackup: vi.fn(() => {
        throw new Error("Sin espacio");
      }),
      readBackupFile: vi.fn(async () => "contenido roto"),
      importBackup: vi.fn(() => {
        throw new Error("El archivo no es una copia de seguridad de Kreader.");
      }),
    });
    dom.root.querySelector("#settings-backup-export").click();
    expect(dom.root.querySelector("#settings-backup-status").textContent).toBe("Sin espacio");

    const fileInput = dom.root.querySelector("#settings-backup-file-input");
    Object.defineProperty(fileInput, "files", {
      value: [{ name: "malo.json" }],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event("change"));
    await flush();
    expect(dom.root.querySelector("#settings-backup-status").textContent).toContain(
      "no es una copia de seguridad",
    );
  });

  it("activa/desactiva la sincronización local y sincroniza manualmente", () => {
    saveAppSettings({ syncEnabled: true }, storage);
    create();
    const checkbox = dom.root.querySelector("#settings-sync-enabled");
    expect(checkbox.checked).toBe(true);

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).syncEnabled).toBe(false);
    expect(dom.root.querySelector("#settings-sync-status").textContent).toContain("desactivada");
    expect(sync.broadcast).toHaveBeenCalled();

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).syncEnabled).toBe(true);
    expect(dom.root.querySelector("#settings-sync-status").textContent).toContain("activada");

    dom.root.querySelector("#settings-sync-now").click();
    expect(sync.syncNow).toHaveBeenCalledTimes(1);
    expect(dom.root.querySelector("#settings-sync-status").textContent).toContain("completada");
  });

  it("aplica ajustes recibidos por sincronización remota sin volver a emitir", () => {
    create();
    const remote = {
      theme: "light",
      accentColor: "#0f8b8d",
      fontStyle: "system",
      pdfScale: 3,
      epubFontSize: 160,
      syncEnabled: true,
      locale: "es",
      libraryName: "Mi biblioteca remota",
      dictionaryShortcut: "Shift",
      vocabularyEnabled: true,
    };
    controller.applyRemoteSettings(remote, { source: "broadcast", at: 900 });
    expect(loadAppSettings(storage)).toEqual(remote);
    expect(adapter.applyAccent).toHaveBeenLastCalledWith("#0f8b8d");
    expect(adapter.applyTheme).toHaveBeenLastCalledWith("light");
    expect(adapter.applyPdfScale).toHaveBeenLastCalledWith(3);
    expect(adapter.applyEpubFontSize).toHaveBeenLastCalledWith(160);
    expect(sync.broadcast).not.toHaveBeenCalled();
  });

  it("permite renombrar la biblioteca y restablecer su nombre predeterminado", () => {
    create();
    const input = dom.root.querySelector("#settings-library-name");
    expect(input.value).toBe("");

    input.value = "  Mis   lecturas ";
    input.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).libraryName).toBe("Mis lecturas");
    expect(input.value).toBe("Mis lecturas");
    expect(sync.broadcast).toHaveBeenCalled();

    dom.root.querySelector("#settings-library-name-reset").click();
    expect(loadAppSettings(storage).libraryName).toBe("");
    expect(input.value).toBe("");
  });

  it("cambia el idioma de la interfaz, actualiza textos y lo persiste", () => {
    create();
    const select = dom.root.querySelector("#settings-locale-select");
    expect(select.value).toBe("es");
    expect(dom.root.querySelector("#settings-title").textContent.trim()).toBe("Ajustes");
    expect(dom.root.querySelector(".settings-swatch").getAttribute("aria-label")).toContain("Azul");

    select.value = "en";
    select.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).locale).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(dom.root.querySelector("#settings-title").textContent).toBe("Settings");
    expect(dom.root.querySelector("#settings-appearance-title").textContent).toBe("Appearance");
    expect(dom.root.querySelector(".settings-swatch").getAttribute("aria-label")).toContain("Blue");

    select.value = "es";
    select.dispatchEvent(new Event("change"));
    expect(loadAppSettings(storage).locale).toBe("es");
    expect(document.documentElement.lang).toBe("es");
    expect(dom.root.querySelector("#settings-title").textContent).toBe("Ajustes");
  });
});
