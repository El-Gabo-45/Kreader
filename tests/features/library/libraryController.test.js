import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLibraryStore } from "../../../features/library/libraryStore.js";
import { createLibraryService, LibraryError } from "../../../features/library/libraryService.js";
import { createLibraryController } from "../../../features/library/libraryController.js";
import { progressFileFromBook } from "../../../features/library/libraryModel.js";
import { saveReadingProgress } from "../../../shared/storage/readingProgress.js";
import { updateAppSettings } from "../../../shared/storage/appSettings.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function readText(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("No se pudo leer el blob"));
    reader.readAsText(blob);
  });
}

function mountLibraryDom() {
  const parsed = new DOMParser().parseFromString(INDEX_HTML, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  return {
    root: document.getElementById("library-view"),
    toggle: document.querySelector(".toolbar__button--library"),
  };
}

function makeFile(name, content = "contenido", options = {}) {
  return new File([content], name, {
    type: options.type || (name.endsWith(".epub") ? "application/epub+zip" : "application/pdf"),
    lastModified: options.lastModified ?? 100,
  });
}

function makeFileHandle(name, file) {
  return { kind: "file", name, getFile: async () => file };
}

function makeDirHandle(name, children = [], options = {}) {
  return Object.assign(Object.create({ fakeHandle: true }), {
    kind: "directory",
    name,
    children,
    async *entries() {
      for (const child of this.children) yield [child.name, child];
    },
    async getDirectoryHandle(target) {
      const child = this.children.find((item) => item.kind === "directory" && item.name === target);
      if (!child) throw new Error(`No existe ${target}`);
      return child;
    },
    async getFileHandle(target) {
      const child = this.children.find((item) => item.kind === "file" && item.name === target);
      if (!child) throw new Error(`No existe ${target}`);
      return child;
    },
    ...options,
  });
}

function defaultInspector(file) {
  return {
    title: `Libro ${file.name.replace(/\.[^.]+$/, "")}`,
    author: "Autora",
    totalPages: file.name.includes("cover") || file.name.includes("uno") ? 10 : null,
    coverBlob: file.name.includes("cover") ? new Blob(["cover"], { type: "image/jpeg" }) : null,
  };
}

function setupService(options = {}) {
  const store = createLibraryStore({ indexedDB: null });
  let clock = 1000;
  let ids = 0;
  const inspectBook = options.inspectBook || vi.fn(defaultInspector);
  const service = createLibraryService({
    store,
    inspectBook,
    now: () => (clock += 10),
    createId: (prefix) => `${prefix}-${(ids += 1)}`,
  });
  return { store, service, inspectBook };
}

async function addImportedBook(service, name, content = "contenido", extra = {}) {
  const file = makeFile(name, content, extra);
  await service.importFiles([file], {
    createSource: true,
    rootName: extra.rootName || "Mis libros",
  });
  const state = await service.loadState();
  return state.books.find((book) => book.fileName === name);
}

describe("libraryController (interfaz de biblioteca)", () => {
  let controllers = [];
  let dom;

  function createController(service, overrides = {}) {
    const controller = createLibraryController({
      service,
      root: dom.root,
      toggleButton: dom.toggle,
      autoRefresh: false,
      confirmAction: vi.fn(() => true),
      ...overrides,
    });
    controllers.push(controller);
    return controller;
  }

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => ({ ok: true, text: async () => `<svg data-src="${url}"></svg>` })),
    );
    controllers = [];
    dom = mountLibraryDom();
  });

  afterEach(() => {
    for (const controller of controllers) controller.destroy();
    controllers = [];
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("muestra la biblioteca con resumen, filtros, búsqueda, orden y continuar leyendo", async () => {
    const { service } = setupService();
    const first = await addImportedBook(service, "uno.pdf", "contenido uno");
    await addImportedBook(service, "dos.epub", "contenido dos");
    saveReadingProgress(progressFileFromBook(first), first.docType, { page: 5, fraction: 0.5 });

    const controller = createController(service);
    await controller.open();

    expect(dom.root.hidden).toBe(false);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(2);
    expect(dom.root.querySelector("#library-summary").textContent).toContain("2 libros");
    expect(dom.root.querySelector("#library-summary").textContent).toContain("1 leyendo");
    expect(dom.root.querySelector('[data-filter-count="all"]').textContent).toBe("2");
    expect(dom.root.querySelector('[data-filter-count="reading"]').textContent).toBe("1");

    const continueSection = dom.root.querySelector("#library-continue");
    expect(continueSection.hidden).toBe(false);
    expect(continueSection.textContent).toContain("Continuar leyendo");
    expect(continueSection.textContent).toContain("Libro uno");
    expect(continueSection.textContent).toContain("50 %");
    expect(dom.root.querySelector(".library-card__cover-progress span").style.width).toBe("50%");

    const readingFilter = dom.root.querySelector('[data-filter="reading"]');
    readingFilter.click();
    expect(readingFilter.getAttribute("aria-pressed")).toBe("true");
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    expect(continueSection.hidden).toBe(true);

    dom.root.querySelector('[data-filter="favorites"]').click();
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(0);
    const empty = dom.root.querySelector("#library-empty");
    expect(empty.hidden).toBe(false);
    expect(dom.root.querySelector("#library-empty-title").textContent).toBe("Sin resultados");
    const clearButton = dom.root.querySelector('[data-empty-action="clear-filters"]');
    expect(clearButton.hidden).toBe(false);
    clearButton.click();
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(2);
    expect(empty.hidden).toBe(true);
    expect(continueSection.hidden).toBe(false);

    const search = dom.root.querySelector("#library-search-input");
    search.value = "zzz";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(0);
    search.value = "DOS";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    expect(dom.root.querySelector(".library-card__title").textContent).toBe("Libro dos");
    controller.clearFilters();
    expect(search.value).toBe("");

    const sort = dom.root.querySelector("#library-sort-select");
    sort.value = "title";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(controller.getView().sort).toBe("title");
    expect(
      Array.from(dom.root.querySelectorAll(".library-card__title")).map((node) => node.textContent),
    ).toEqual(["Libro dos", "Libro uno"]);
    controller.setSort("invalido");
    expect(controller.getView().sort).toBe("title");

    controller.close();
    expect(dom.root.hidden).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("false");

    dom.toggle.click();
    await flush();
    expect(controller.getView().open).toBe(true);
    expect(dom.root.hidden).toBe(false);
    dom.toggle.click();
    expect(controller.getView().open).toBe(false);
  });

  it("abre portadas desde almacén y alterna favoritos desde tarjeta y menú", async () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:portada-1");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    try {
      const { service } = setupService();
      await addImportedBook(service, "cover-uno.pdf", "contenido");
      const controller = createController(service);
      await controller.open();
      await flush();

      const image = dom.root.querySelector(".library-cover__image");
      expect(image).not.toBeNull();
      expect(image.getAttribute("src")).toBe("blob:portada-1");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(dom.root.querySelector(".library-cover__initials").textContent).toBe("LC");

      const fav = dom.root.querySelector(".library-card__favorite");
      expect(fav.getAttribute("aria-pressed")).toBe("false");
      fav.click();
      await flush();
      expect(controller.getState().books[0].favorite).toBe(true);
      const favActive = dom.root.querySelector(".library-card__favorite");
      expect(favActive.getAttribute("aria-pressed")).toBe("true");
      expect(favActive.classList.contains("library-card__favorite--active")).toBe(true);
      expect(dom.root.querySelector('[data-filter-count="favorites"]').textContent).toBe("1");

      const menuButton = dom.root.querySelector(".library-card__menu-button");
      menuButton.click();
      const menu = dom.root.querySelector("#library-book-menu");
      expect(menu.hidden).toBe(false);
      expect(menuButton.getAttribute("aria-expanded")).toBe("true");
      expect(menu.querySelector(".library-menu__title").textContent).toBe("Libro cover-uno");
      const favoriteItem = Array.from(menu.querySelectorAll(".library-menu__item")).find(
        (item) => item.textContent === "Quitar de favoritos",
      );
      favoriteItem.click();
      await flush();
      expect(controller.getState().books[0].favorite).toBe(false);
      expect(controller.getView().menuBookId).toBe(controller.getState().books[0].id);
      expect(menu.hidden).toBe(false);

      const newCollectionInput = menu.querySelector(".library-menu__new-collection input");
      newCollectionInput.value = "Clásicos";
      menu
        .querySelector(".library-menu__new-collection")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
      expect(controller.getState().collections.map((item) => item.name)).toEqual(["Clásicos"]);
      expect(controller.getState().books[0].collectionIds).toHaveLength(1);
      const collectionItem = menu.querySelector(".library-menu__collection");
      expect(collectionItem.getAttribute("aria-checked")).toBe("true");

      collectionItem.click();
      await flush();
      expect(controller.getState().books[0].collectionIds).toEqual([]);
      expect(menu.querySelector(".library-menu__collection").getAttribute("aria-checked")).toBe(
        "false",
      );

      newCollectionInput.value = "   ";
      menu
        .querySelector(".library-menu__new-collection")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
      expect(dom.root.querySelector("#library-banner").hidden).toBe(false);
      expect(dom.root.querySelector("#library-banner-text").textContent).toContain("nombre");
      dom.root.querySelector("#library-banner-dismiss").click();
      expect(dom.root.querySelector("#library-banner").hidden).toBe(true);

      document.body.click();
      expect(menu.hidden).toBe(true);
      expect(
        dom.root.querySelector(".library-card__menu-button").getAttribute("aria-expanded"),
      ).toBe("false");

      const cardMenu = dom.root.querySelector(".library-card__menu-button");
      cardMenu.click();
      const danger = dom.root.querySelector(".library-menu__item--danger");
      danger.click();
      await flush();
      expect(controller.getState().books).toEqual([]);
      expect(dom.root.querySelector("#library-empty").hidden).toBe(false);
      expect(dom.root.querySelector("#library-empty-title").textContent).toBe(
        "Tu biblioteca está vacía",
      );
      expect(dom.root.querySelector("#library-banner").hidden).toBe(true);

      controller.destroy();
      controllers = controllers.filter((item) => item !== controller);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:portada-1");
    } finally {
      if (originalCreate === undefined) delete URL.createObjectURL;
      else
        Object.defineProperty(URL, "createObjectURL", {
          value: originalCreate,
          configurable: true,
        });
      if (originalRevoke === undefined) delete URL.revokeObjectURL;
      else
        Object.defineProperty(URL, "revokeObjectURL", {
          value: originalRevoke,
          configurable: true,
        });
    }
  });

  it("crea, selecciona y elimina colecciones desde el panel", async () => {
    const { service } = setupService();
    const one = await addImportedBook(service, "uno.pdf");
    await addImportedBook(service, "dos.pdf");
    const confirmAction = vi.fn(() => true);
    const controller = createController(service, { confirmAction });
    await controller.open();

    const collectionsTab = dom.root.querySelector('[data-filter="collections"]');
    collectionsTab.click();
    const panel = dom.root.querySelector("#library-collections-panel");
    expect(panel.hidden).toBe(false);
    expect(dom.root.querySelector(".library-collections-empty")).not.toBeNull();

    const form = dom.root.querySelector("#library-collection-form");
    const input = dom.root.querySelector("#library-collection-name");
    input.value = "Viajes";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(controller.getState().collections).toHaveLength(1);
    expect(input.value).toBe("");
    expect(dom.root.querySelector(".library-collection__name").textContent).toBe("Viajes");
    expect(dom.root.querySelector("#library-status").textContent).toContain("Viajes");

    input.value = "viajes";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(controller.getState().collections).toHaveLength(1);
    expect(dom.root.querySelector("#library-banner").hidden).toBe(false);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("Ya existe");

    const collectionId = controller.getState().collections[0].id;
    await service.setBookCollections(one.id, [collectionId]);
    await controller.reloadState();

    const collectionButton = dom.root.querySelector(".library-collection__select");
    expect(collectionButton.textContent).toContain("1 libro");
    collectionButton.click();
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    const selected = dom.root.querySelector(".library-collection--active");
    expect(selected).not.toBeNull();
    expect(selected.querySelector(".library-collection__select").getAttribute("aria-pressed")).toBe(
      "true",
    );
    selected.querySelector(".library-collection__select").click();
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(2);

    dom.root.querySelector(".library-collection__delete").click();
    await flush();
    expect(confirmAction).toHaveBeenCalledWith(expect.stringContaining("Viajes"));
    expect(controller.getState().collections).toEqual([]);
    expect(controller.getState().books.find((book) => book.id === one.id).collectionIds).toEqual(
      [],
    );
    expect(dom.root.querySelector(".library-collections-empty")).not.toBeNull();

    dom.root.querySelector('[data-filter="all"]').click();
    expect(panel.hidden).toBe(true);
  });

  it("gestiona fuentes: panel, aviso de permisos, reconexión y eliminación", async () => {
    const permission = { value: "prompt" };
    const handle = makeDirHandle(
      "Carpeta de libros",
      [makeFileHandle("uno.pdf", makeFile("uno.pdf"))],
      {
        queryPermission: vi.fn(async () => permission.value),
        requestPermission: vi.fn(async () => {
          permission.value = "granted";
          return "granted";
        }),
      },
    );
    const { service, store } = setupService();
    const { source } = await service.addDirectoryHandle(handle);
    permission.value = "prompt";
    await store.putSource({ ...source, permission: "prompt" });

    const confirmAction = vi.fn(() => true);
    const controller = createController(service, { confirmAction });
    await controller.open();

    expect(dom.root.querySelector("#library-sources-panel").hidden).toBe(true);
    const banner = dom.root.querySelector("#library-banner");
    expect(banner.hidden).toBe(false);
    expect(banner.classList.contains("library-banner--warning")).toBe(true);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("permiso");
    const action = dom.root.querySelector("#library-banner-action");
    expect(action.hidden).toBe(false);
    expect(action.textContent).toBe("Ver fuentes");
    action.click();
    expect(dom.root.querySelector("#library-banner").hidden).toBe(true);
    expect(dom.root.querySelector("#library-sources-panel").hidden).toBe(false);

    const row = dom.root.querySelector(".library-source");
    expect(row.textContent).toContain("Carpeta de libros");
    expect(row.textContent).toContain("1 libro");
    expect(row.textContent).toContain("Permiso necesario");
    expect(dom.root.querySelectorAll(".library-source button")).toHaveLength(3);
    expect(dom.root.querySelector(".library-sources-list [data-icon]").dataset.icon).toBe("folder");

    const reconnect = Array.from(row.querySelectorAll("button")).find(
      (button) => button.textContent === "Reconectar",
    );
    reconnect.click();
    await flush();
    expect(handle.requestPermission).toHaveBeenCalledTimes(2);
    expect(dom.root.querySelector(".library-source").textContent).not.toContain(
      "Permiso necesario",
    );
    expect(dom.root.querySelector(".library-source__meta").textContent).toContain("Actualizada");
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain(
      "ya estaban en la biblioteca",
    );

    const sourcesBtn = dom.root.querySelector("#library-sources-btn");
    sourcesBtn.click();
    expect(sourcesBtn.getAttribute("aria-expanded")).toBe("false");
    expect(dom.root.querySelector("#library-sources-panel").hidden).toBe(true);
    sourcesBtn.click();
    expect(dom.root.querySelector("#library-sources-panel").hidden).toBe(false);

    const remove = Array.from(dom.root.querySelectorAll(".library-source button")).find(
      (button) => button.textContent === "Quitar",
    );
    remove.click();
    await flush();
    expect(confirmAction).toHaveBeenCalledWith(expect.stringContaining("Carpeta de libros"));
    expect(controller.getState().sources).toEqual([]);
    expect(controller.getState().books).toEqual([]);
    expect(dom.root.querySelector(".library-sources-list").textContent).toContain(
      "Todavía no has añadido",
    );

    controller.close();
    banner.hidden = true;
    controller.open();
    await flush();
    expect(controller.getState().sources).toEqual([]);
    expect(controller.getView().sourcesOpen).toBe(false);
  });

  it("abre libros desde la tarjeta y cierra la biblioteca; maneja errores y cancelación", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { service } = setupService();
    const book = await addImportedBook(service, "uno.pdf");
    const onOpenBook = vi.fn(async () => true);
    const controller = createController(service, { onOpenBook });
    await controller.open();

    dom.root.querySelector(".library-card__cover-button").click();
    await flush();
    expect(onOpenBook).toHaveBeenCalledTimes(1);
    const openedFile = onOpenBook.mock.calls[0][0];
    expect(openedFile.name).toBe("uno.pdf");
    expect(await readText(openedFile)).toBe("contenido");
    expect(onOpenBook.mock.calls[0][1].id).toBe(book.id);
    expect(
      controller.getState().books.find((item) => item.id === book.id).lastOpenedAt,
    ).toBeGreaterThan(0);
    expect(controller.getView().open).toBe(false);
    expect(dom.root.hidden).toBe(true);

    await controller.open();
    controller.close();

    const blockingOpen = vi.fn(async () => false);
    const rejecting = createController(service, { onOpenBook: blockingOpen });
    await rejecting.open();
    await rejecting.openBook(book.id);
    expect(blockingOpen).toHaveBeenCalledTimes(1);
    expect(rejecting.getView().open).toBe(true);
    expect(dom.root.hidden).toBe(false);

    const getBookFileSpy = vi
      .spyOn(service, "getBookFile")
      .mockRejectedValueOnce(new LibraryError("permission", "Falta permiso para abrir el libro."));
    await rejecting.openBook(book.id);
    expect(getBookFileSpy).toHaveBeenCalled();
    const banner = dom.root.querySelector("#library-banner");
    expect(banner.hidden).toBe(false);
    expect(banner.classList.contains("library-banner--warning")).toBe(true);
    expect(dom.root.querySelector("#library-banner-text").textContent).toBe(
      "Falta permiso para abrir el libro.",
    );
    expect(dom.root.querySelector("#library-banner-action").textContent).toBe("Ver fuentes");
    dom.root.querySelector("#library-banner-action").click();
    expect(dom.root.querySelector("#library-sources-panel").hidden).toBe(false);

    dom.root.querySelector(".library-card__menu-button").click();
    vi.spyOn(service, "getBookFile").mockRejectedValueOnce(
      new LibraryError("missing", "No se encontró el archivo."),
    );
    const openItem = dom.root.querySelector(".library-menu__item");
    expect(["Abrir libro", "Seguir leyendo"]).toContain(openItem.textContent);
    openItem.click();
    await flush();
    expect(dom.root.querySelector("#library-banner-text").textContent).toBe(
      "No se encontró el archivo.",
    );
    expect(dom.root.querySelector("#library-banner-action").textContent).toBe("Actualizar");

    vi.spyOn(service, "getBookFile").mockRejectedValueOnce(new Error("fallo inesperado"));
    await rejecting.openBook(book.id);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain(
      "fallo inesperado",
    );
    expect(await rejecting.openBook("no-existe")).toBe(false);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain(
      "ya no está en la biblioteca",
    );

    const noopController = createController(service);
    await noopController.open();
    expect(await noopController.openBook(book.id)).toBe(true);
    expect(dom.root.hidden).toBe(true);
    expect(noopController.getView().open).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("importa archivos y carpetas desde inputs y por arrastrar y soltar", async () => {
    const { service } = setupService();
    const controller = createController(service);
    await controller.open();
    expect(dom.root.querySelector("#library-empty").hidden).toBe(false);
    expect(dom.root.querySelector('[data-empty-action="add-folder"]').hidden).toBe(false);

    const filesInput = dom.root.querySelector("#library-files-input");
    const loose = makeFile("suelto.pdf", "pdf suelto", { lastModified: 50 });
    Object.defineProperty(filesInput, "files", { value: [loose], configurable: true });
    filesInput.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(controller.getState().books.map((book) => book.fileName)).toEqual(["suelto.pdf"]);
    expect(controller.getState().sources[0].name).toBe("Archivos locales");
    expect(
      dom.root.querySelector("#library-banner").classList.contains("library-banner--success"),
    ).toBe(true);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("1 libro nuevo");

    const folderInput = dom.root.querySelector("#library-folder-input");
    const nested = makeFile("novedad.epub", "epub anidado");
    Object.defineProperty(nested, "webkitRelativePath", { value: "Estante/ciencia/novedad.epub" });
    Object.defineProperty(folderInput, "files", { value: [nested], configurable: true });
    folderInput.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(
      controller
        .getState()
        .books.map((book) => book.fileName)
        .sort(),
    ).toEqual(["novedad.epub", "suelto.pdf"]);
    expect(controller.getState().sources.map((source) => source.name)).toContain("Estante");
    expect(
      controller.getState().books.find((book) => book.fileName === "novedad.epub"),
    ).toMatchObject({
      relativePath: "ciencia/novedad.epub",
      format: "epub",
      docType: "epub",
    });

    const dropped = makeFile("drop.pdf", "drop contenido");
    const overlay = dom.root.querySelector("#library-drop-overlay");
    const dragEnter = new Event("dragenter", { bubbles: true, cancelable: true });
    Object.defineProperty(dragEnter, "dataTransfer", { value: { types: ["Files"], items: [] } });
    dom.root.dispatchEvent(dragEnter);
    expect(overlay.classList.contains("library-drop-overlay--visible")).toBe(true);

    const dragOver = new Event("dragover", { bubbles: true, cancelable: true });
    Object.defineProperty(dragOver, "dataTransfer", {
      value: { types: ["Files"], items: [], dropEffect: "" },
    });
    dom.root.dispatchEvent(dragOver);
    expect(dragOver.defaultPrevented).toBe(true);

    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: { types: ["Files"], items: [], files: [dropped] },
    });
    dom.root.dispatchEvent(drop);
    await flush();
    expect(overlay.classList.contains("library-drop-overlay--visible")).toBe(false);
    expect(controller.getState().books.map((book) => book.fileName)).toContain("drop.pdf");

    const irrelevantDrag = new Event("dragenter", { bubbles: true, cancelable: true });
    Object.defineProperty(irrelevantDrag, "dataTransfer", { value: { types: [], items: [] } });
    dom.root.dispatchEvent(irrelevantDrag);
    expect(overlay.classList.contains("library-drop-overlay--visible")).toBe(false);

    const rejected = await controller.importFileList([makeFile("nota.txt", "texto")]);
    expect(rejected.ignored).toBe(1);
    expect(
      dom.root.querySelector("#library-banner").classList.contains("library-banner--warning"),
    ).toBe(true);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain(
      "No se encontraron libros compatibles",
    );

    dom.root.querySelector('[data-empty-action="add-files"]').click();
    expect(dom.root.querySelector("#library-empty").hidden).toBe(true);
  });

  it("permite soltar carpetas mediante handles del sistema de archivos", async () => {
    const { service } = setupService();
    const controller = createController(service);
    await controller.open();

    const handle = makeDirHandle("Soltada", [
      makeFileHandle("carpeta.pdf", makeFile("carpeta.pdf")),
    ]);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: {
        types: ["Files"],
        items: [
          {
            kind: "file",
            getAsFileSystemHandle: vi.fn(async () => handle),
          },
        ],
        files: [],
      },
    });
    dom.root.dispatchEvent(drop);
    await flush();
    await flush();
    expect(controller.getState().sources.map((source) => source.name)).toContain("Soltada");
    expect(controller.getState().books.map((book) => book.fileName)).toEqual(["carpeta.pdf"]);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("1 libro nuevo");
  });

  it("muestra el menú contextual con clic derecho y lo cierra con Escape", async () => {
    const { service } = setupService();
    await addImportedBook(service, "uno.pdf");
    const controller = createController(service);
    await controller.open();
    const card = dom.root.querySelector(".library-card");
    card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = dom.root.querySelector("#library-book-menu");
    expect(menu.hidden).toBe(false);
    expect(menu.style.left).toMatch(/px$/);
    expect(menu.style.top).toMatch(/px$/);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(menu.hidden).toBe(true);
    expect(controller.getView().open).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(controller.getView().open).toBe(false);
  });

  it("actualiza automáticamente al abrir respetando el intervalo y sin pedir permisos", async () => {
    let currentTime = 10000;
    const handle = makeDirHandle("Auto", [makeFileHandle("uno.pdf", makeFile("uno.pdf"))]);
    const { service } = setupService();
    const { source } = await service.addDirectoryHandle(handle);
    const scanSpy = vi.spyOn(service, "scanSource");
    const controller = createController(service, {
      autoRefresh: true,
      autoRefreshIntervalMs: 1000,
      now: () => currentTime,
    });

    await controller.open();
    expect(scanSpy).toHaveBeenCalledTimes(1);
    expect(scanSpy.mock.calls[0][1]).toMatchObject({ interactivePermission: false });
    expect(controller.getState().books).toHaveLength(1);
    expect(source.kind).toBe("directory");

    handle.children.push(makeFileHandle("dos.pdf", makeFile("dos.pdf")));
    controller.close();
    await controller.open();
    expect(scanSpy).toHaveBeenCalledTimes(1);
    expect(controller.getState().books).toHaveLength(1);

    currentTime += 5000;
    controller.close();
    await controller.open();
    expect(scanSpy).toHaveBeenCalledTimes(2);
    expect(controller.getState().books).toHaveLength(2);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("1 libro nuevo");

    controller.close();
    currentTime += 5000;
    await controller.open();
    expect(scanSpy).toHaveBeenCalledTimes(3);
    expect(dom.root.querySelector("#library-banner").hidden).toBe(true);
    expect(controller.getView().sourcesOpen).toBe(false);

    const manualRefresh = dom.root.querySelector("#library-refresh");
    handle.children.push(makeFileHandle("tres.pdf", makeFile("tres.pdf")));
    manualRefresh.click();
    await flush();
    expect(scanSpy).toHaveBeenCalledTimes(4);
    expect(controller.getState().books).toHaveLength(3);
  });

  it("notifica documentos abiertos desde fuera y tolera errores", async () => {
    const { service } = setupService();
    const book = await addImportedBook(service, "uno.pdf");
    const controller = createController(service);
    await controller.open();
    expect(controller.getState().books[0].lastOpenedAt).toBe(null);
    const updated = await controller.notifyDocumentOpened(progressFileFromBook(book));
    expect(updated.id).toBe(book.id);
    expect(controller.getState().books[0].lastOpenedAt).toBeGreaterThan(0);

    const notifySpy = vi.spyOn(service, "notifyFileOpened").mockRejectedValueOnce(new Error("x"));
    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await controller.notifyDocumentOpened(book)).toBe(null);
    expect(consoleSpy).toHaveBeenCalled();
    notifySpy.mockRestore();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(service, "loadState").mockRejectedValueOnce(new Error("sin almacén"));
    const failing = createController(service);
    await failing.open();
    expect(
      dom.root.querySelector("#library-banner").classList.contains("library-banner--error"),
    ).toBe(true);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("sin almacén");
    errorSpy.mockRestore();
  });

  it("avisa al abrir y cerrar la biblioteca mediante callbacks", async () => {
    const { service } = setupService();
    const book = await addImportedBook(service, "uno.pdf");
    const onOpenBook = vi.fn(async () => true);
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const controller = createController(service, { onOpenBook, onOpen, onClose });

    await controller.open();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    controller.open();
    await flush();
    expect(onOpen).toHaveBeenCalledTimes(1);

    controller.close();
    expect(onClose).toHaveBeenCalledTimes(1);

    await controller.open();
    expect(onOpen).toHaveBeenCalledTimes(2);
    await controller.openBook(book.id);
    expect(onOpenBook).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("ofrece a los PDF la misma paridad que a EPUB en la biblioteca", async () => {
    const inspectBook = vi.fn((file) => ({
      title: `Libro ${file.name.replace(/\.[^.]+$/, "")}`,
      author: "Autora",
      totalPages: 10,
      coverBlob: null,
    }));
    const { service } = setupService({ inspectBook });
    const alfa = await addImportedBook(service, "alfa.pdf", "pdf alfa");
    const zeta = await addImportedBook(service, "zeta.pdf", "pdf zeta");
    await addImportedBook(service, "beta.epub", "epub beta");
    saveReadingProgress(progressFileFromBook(alfa), alfa.docType, { page: 5 });
    const onOpenBook = vi.fn(async () => true);
    const controller = createController(service, { onOpenBook });
    await controller.open();

    expect(controller.getState().books).toHaveLength(3);

    controller.setSearch("zeta");
    expect(
      Array.from(dom.root.querySelectorAll(".library-card__title")).map((node) => node.textContent),
    ).toEqual(["Libro zeta"]);
    controller.clearFilters();

    controller.setSort("progress");
    expect(
      Array.from(dom.root.querySelectorAll(".library-card__title")).map((node) => node.textContent),
    ).toEqual(["Libro alfa", "Libro beta", "Libro zeta"]);
    expect(dom.root.querySelector("#library-continue").textContent).toContain("Libro alfa");
    expect(dom.root.querySelector("#library-continue").textContent).toContain("44 %");

    controller.setFilter("reading");
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    expect(dom.root.querySelector(".library-card__title").textContent).toBe("Libro alfa");
    controller.setFilter("all");

    await controller.toggleFavorite(zeta.id);
    expect(controller.getState().books.find((book) => book.id === zeta.id).favorite).toBe(true);
    controller.setFilter("favorites");
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    expect(dom.root.querySelector(".library-card__title").textContent).toBe("Libro zeta");
    controller.setFilter("all");

    await controller.createCollectionForBook(alfa.id, "Colección PDF");
    const collection = controller.getState().collections[0];
    expect(collection.name).toBe("Colección PDF");
    expect(controller.getState().books.find((book) => book.id === alfa.id).collectionIds).toEqual([
      collection.id,
    ]);
    controller.selectCollection(collection.id);
    expect(dom.root.querySelectorAll(".library-card")).toHaveLength(1);
    expect(dom.root.querySelector(".library-card__title").textContent).toBe("Libro alfa");

    dom.root.querySelector(".library-card__cover-button").click();
    await flush();
    expect(onOpenBook).toHaveBeenCalledTimes(1);
    expect(onOpenBook.mock.calls[0][0].name).toBe("alfa.pdf");
    expect(onOpenBook.mock.calls[0][1].id).toBe(alfa.id);
    expect(controller.getView().open).toBe(false);
  });

  it("oculta la barra del lector al abrir, renombra la biblioteca y abre sus ajustes", async () => {
    localStorage.clear();
    const { service } = setupService();
    const onOpenSettings = vi.fn();
    const controller = createController(service, { onOpenSettings });

    expect(dom.root.querySelector("#library-title").textContent).toBe("Mi biblioteca");
    await controller.open();
    expect(document.body.classList.contains("library-open")).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");

    dom.root.querySelector("#library-settings-btn").click();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    updateAppSettings({ libraryName: "  Estantería   de Ana " }, { source: "test" });
    expect(dom.root.querySelector("#library-title").textContent).toBe("Estantería de Ana");
    expect(dom.root.getAttribute("aria-label")).toBe("Estantería de Ana");

    updateAppSettings({ libraryName: "" }, { source: "test" });
    expect(dom.root.querySelector("#library-title").textContent).toBe("Mi biblioteca");

    controller.close();
    expect(document.body.classList.contains("library-open")).toBe(false);
  });

  it("usa el botón global de ajustes como respaldo si no se pasa onOpenSettings", async () => {
    const { service } = setupService();
    const controller = createController(service);
    const toolbarSettings = document.querySelector(".toolbar__button--settings");
    const clickSpy = vi.spyOn(toolbarSettings, "click").mockImplementation(() => {});

    await controller.open();
    dom.root.querySelector("#library-settings-btn").click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  it("muestra banner de error si falla la importación o el escaneo manual", async () => {
    const handle = makeDirHandle("Falla", [], {
      entries() {
        throw new Error("disco ilegible");
      },
    });
    const { service } = setupService();
    const controller = createController(service);
    await controller.open();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await controller.addDirectoryHandle(handle);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("disco ilegible");

    vi.spyOn(service, "importFiles").mockRejectedValueOnce(new Error("espacio lleno"));
    await controller.importFileList([makeFile("x.pdf")]);
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain("espacio lleno");

    await controller.addDirectoryHandle(makeDirHandle("Otra", []));
    await controller.addDirectoryHandle(makeDirHandle("Otra mas", []));
    expect(dom.root.querySelector("#library-banner-text").textContent).toContain(
      "No se encontraron libros compatibles",
    );

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
