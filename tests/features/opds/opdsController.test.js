import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createOpdsController } from "../../../features/opds/opdsController.js";
import { loadOpdsCatalogs } from "../../../features/opds/opdsStore.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function createMemoryStorage() {
  const data = new Map();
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
    root: document.getElementById("library-opds-panel"),
    toggle: document.getElementById("library-opds-btn"),
  };
}

function makeFeed(url = "https://opds.example/root") {
  return {
    title: "Catálogo raíz",
    url,
    links: [],
    entries: [
      {
        id: "nav-1",
        title: "Ficción",
        author: "",
        summary: "Sección de novelas",
        kind: "navigation",
        navigation: [{ href: "https://opds.example/fiction", title: "Ficción" }],
        acquisitions: [],
      },
      {
        id: "book-1",
        title: "Cuento",
        author: "Ana",
        summary: "Resumen",
        kind: "publication",
        navigation: [],
        acquisitions: [
          {
            href: "https://opds.example/cuento.epub",
            type: "application/epub+zip",
            format: "epub",
            formatLabel: "EPUB",
          },
        ],
      },
    ],
  };
}

describe("opdsController", () => {
  let dom;
  let storage;
  let service;
  let controller;
  let onImported;
  let confirmAction;

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => ({ ok: true, text: async () => `<svg data-src="${url}"></svg>` })),
    );
    dom = mountDom();
    storage = createMemoryStorage();
    service = {
      loadFeed: vi.fn(async (url) => makeFeed(url)),
      loadLocalFeed: vi.fn(async () => ({ ...makeFeed("local"), title: "Catálogo local" })),
      importEntry: vi.fn(async () => ({ added: 1, updated: 0, skipped: 0, ignored: 0 })),
    };
    onImported = vi.fn(async () => {});
    confirmAction = vi.fn(() => true);
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function create(overrides = {}) {
    controller = createOpdsController({
      root: dom.root,
      toggleButton: dom.toggle,
      service,
      storage,
      onImported,
      confirmAction,
      now: () => 500,
      ...overrides,
    });
    return controller;
  }

  it("abre y cierra el panel y muestra el estado vacío", () => {
    create();
    expect(dom.root.hidden).toBe(true);
    expect(dom.root.querySelector("#opds-catalogs").textContent).toContain(
      "Todavía no has añadido",
    );
    dom.toggle.click();
    expect(dom.root.hidden).toBe(false);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");
    dom.root.querySelector("#opds-panel-close").click();
    expect(dom.root.hidden).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(dom.root.hidden).toBe(true);
  });

  it("añade un catálogo por URL, lo guarda, lo abre y renderiza sus entradas", async () => {
    create();
    dom.toggle.click();
    dom.root.querySelector("#opds-catalog-name").value = "Mi catálogo";
    dom.root.querySelector("#opds-catalog-url").value = "opds.example/root";
    dom.root
      .querySelector("#opds-catalog-form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    await flush();

    expect(service.loadFeed).toHaveBeenCalledWith("https://opds.example/root");
    const catalogs = loadOpdsCatalogs(storage);
    expect(catalogs).toHaveLength(1);
    expect(catalogs[0]).toMatchObject({
      name: "Mi catálogo",
      url: "https://opds.example/root",
      addedAt: 500,
    });
    expect(dom.root.querySelector("#opds-catalog-name").value).toBe("");
    expect(dom.root.querySelector("#opds-catalog-url").value).toBe("");
    expect(dom.root.querySelector(".opds-catalog__name").textContent).toBe("Mi catálogo");
    expect(dom.root.querySelector("#opds-feed").hidden).toBe(false);
    expect(dom.root.querySelector("#opds-feed-title").textContent).toBe("Catálogo raíz");
    const entries = dom.root.querySelectorAll(".opds-entry");
    expect(entries).toHaveLength(2);
    expect(entries[0].textContent).toContain("Ficción");
    expect(entries[1].textContent).toContain("Importar EPUB");
  });

  it("muestra error y no guarda el catálogo si la URL no es válida", async () => {
    create();
    await controller.addCatalog({ url: "ftp://mal.example/opds" });
    expect(dom.root.querySelector("#opds-status").hidden).toBe(false);
    expect(dom.root.querySelector("#opds-status").textContent).toContain("http o https");
    expect(loadOpdsCatalogs(storage)).toEqual([]);
  });

  it("navega a subcatálogos, vuelve atrás y permite importar libros", async () => {
    create();
    const record = await controller.addCatalog({ name: "Raíz", url: "https://opds.example/root" });
    expect(record).not.toBeNull();

    const navButton = Array.from(dom.root.querySelectorAll(".opds-entry button")).find((button) =>
      button.textContent.includes("Ficción"),
    );
    navButton.click();
    await flush();
    expect(service.loadFeed).toHaveBeenLastCalledWith("https://opds.example/fiction");
    expect(controller.getState().history).toHaveLength(1);
    expect(dom.root.querySelector("#opds-feed-back").hidden).toBe(false);

    dom.root.querySelector("#opds-feed-back").click();
    expect(controller.getState().currentFeed.title).toBe("Catálogo raíz");
    expect(dom.root.querySelector("#opds-feed-back").hidden).toBe(true);

    const importButton = Array.from(dom.root.querySelectorAll(".opds-entry button")).find(
      (button) => button.textContent.includes("Importar EPUB"),
    );
    importButton.click();
    await flush();
    expect(service.importEntry).toHaveBeenCalledTimes(1);
    expect(service.importEntry.mock.calls[0][2]).toEqual({ catalogName: "Catálogo raíz" });
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(dom.root.querySelector("#opds-status").dataset.type).toBe("success");
    expect(dom.root.querySelector("#opds-status").textContent).toContain(
      "se añadió a la biblioteca",
    );
  });

  it("informa de errores de descarga y de catálogo sin ocultar la interfaz", async () => {
    service.loadFeed.mockRejectedValueOnce(new Error("CORS bloqueado"));
    create();
    await controller.addCatalog({ url: "https://opds.example/roto" });
    expect(dom.root.querySelector("#opds-status").dataset.type).toBe("error");
    expect(dom.root.querySelector("#opds-status").textContent).toBe("CORS bloqueado");
    expect(dom.root.querySelector("#opds-feed").hidden).toBe(true);

    service.loadFeed.mockResolvedValue(makeFeed());
    await controller.openCatalog(loadOpdsCatalogs(storage)[0]);
    service.importEntry.mockRejectedValueOnce(new Error("No se pudo descargar el archivo."));
    const importButton = Array.from(dom.root.querySelectorAll(".opds-entry button")).find(
      (button) => button.textContent.includes("Importar EPUB"),
    );
    importButton.click();
    await flush();
    expect(dom.root.querySelector("#opds-status").dataset.type).toBe("error");
    expect(dom.root.querySelector("#opds-status").textContent).toContain("No se pudo descargar");
  });

  it("abre catálogos locales y elimina catálogos guardados", async () => {
    create();
    const fileInput = dom.root.querySelector("#opds-catalog-file-input");
    const file = { name: "local.xml", type: "application/atom+xml" };
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    fileInput.dispatchEvent(new Event("change"));
    await flush();
    await flush();
    expect(service.loadLocalFeed).toHaveBeenCalledWith(file);
    expect(dom.root.querySelector("#opds-feed-title").textContent).toBe("Catálogo local");
    expect(dom.root.querySelector("#opds-status").textContent).toContain("Catálogo local");

    const record = await controller.addCatalog({
      name: "Guardado",
      url: "https://opds.example/root",
    });
    controller.removeCatalog(record);
    expect(confirmAction).toHaveBeenCalledWith(expect.stringContaining("Guardado"));
    expect(loadOpdsCatalogs(storage)).toEqual([]);
    expect(dom.root.querySelector("#opds-status").textContent).toContain("quitado");
  });
});
