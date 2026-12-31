import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDictionaryStore } from "../../../features/dictionary/dictionaryStore.js";
import { createDictionaryService } from "../../../features/dictionary/dictionaryService.js";
import { createDictionaryController } from "../../../features/dictionary/dictionaryController.js";

import { readIndexHtml } from "../../helpers.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const INDEX_HTML = readIndexHtml(ROOT);

const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function mountDictionaryDom() {
  const parsed = new DOMParser().parseFromString(INDEX_HTML, "text/html");
  document.body.innerHTML = parsed.body.innerHTML;
  return {
    root: document.getElementById("dictionary-panel"),
    toggle: document.querySelector(".toolbar__button--dictionary"),
    fileInput: document.getElementById("dictionary-file-input"),
    searchInput: document.getElementById("dictionary-search-input"),
    searchForm: document.getElementById("dictionary-search-form"),
    listen: document.getElementById("dictionary-listen-btn"),
    results: document.getElementById("dictionary-results"),
    installed: document.getElementById("dictionary-installed"),
    status: document.getElementById("dictionary-status"),
    summary: document.getElementById("dictionary-summary"),
  };
}

function makeDictionaryFile(name = "diccionario.json", entries = null) {
  const data = {
    title: "Español de prueba",
    entries: entries || [
      { term: "perro", definitions: ["Animal doméstico"] },
      { term: "canción", definitions: ["Composición musical"] },
      {
        term: "riesgo",
        definitions: ["<img src=x onerror=alert(1)><b>negrita</b><script>alert(1)</script>"],
      },
    ],
  };
  return new File([JSON.stringify(data)], name, { type: "application/json" });
}

describe("dictionaryController", () => {
  let dom;
  let controller;
  let confirmAction;

  function setup(serviceOptions = {}, controllerOptions = {}) {
    const store = createDictionaryStore({ indexedDB: null });
    const service = createDictionaryService({
      store,
      createId: () => `test-${Math.random().toString(36).slice(2, 8)}`,
      ...serviceOptions,
    });
    confirmAction = vi.fn(() => true);
    controller = createDictionaryController({
      service,
      root: dom.root,
      toggleButton: dom.toggle,
      confirmAction,
      ...controllerOptions,
    });
    return { store, service };
  }

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => ({ ok: true, text: async () => `<svg data-src="${url}"></svg>` })),
    );
    dom = mountDictionaryDom();
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("abre y cierra el panel con el botón, el botón cerrar y Escape", async () => {
    setup();
    await flush();
    expect(dom.root.hidden).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("false");
    expect(dom.summary.textContent).toBe("Sin diccionarios instalados");
    expect(dom.results.querySelector(".dictionary-empty__title").textContent).toBe(
      "Consulta tus diccionarios",
    );

    dom.toggle.click();
    await flush();
    expect(dom.root.hidden).toBe(false);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("true");
    expect(dom.toggle.classList.contains("toolbar__button--active")).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dom.root.hidden).toBe(true);
    expect(dom.toggle.getAttribute("aria-expanded")).toBe("false");

    dom.toggle.click();
    await flush();
    document.getElementById("dictionary-close").click();
    expect(dom.root.hidden).toBe(true);
  });

  it("importa un diccionario y lo muestra en instalados", async () => {
    setup();
    await flush();
    await controller.importFiles([makeDictionaryFile()]);

    expect(controller.getState().dictionaries).toHaveLength(1);
    expect(dom.summary.textContent).toBe("1 diccionario instalado · 3 entradas · 1 activo");
    expect(dom.status.hidden).toBe(false);
    expect(dom.status.dataset.state).toBe("success");
    expect(dom.status.textContent).toContain("Español de prueba");
    expect(dom.installed.textContent).toContain("Español de prueba");
    expect(dom.installed.textContent).toContain("JSON");
    expect(dom.installed.textContent).toContain("3 entradas");
  });

  it("consulta desde el formulario y renderiza definiciones como texto seguro", async () => {
    setup();
    await flush();
    await controller.importFiles([makeDictionaryFile()]);

    dom.searchInput.value = "riesgo";
    dom.searchForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(
      () => {
        expect(dom.results.querySelectorAll(".dictionary-entry")).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    expect(dom.results.querySelector(".dictionary-entry__term").textContent).toBe("riesgo");
    const definition = dom.results.querySelector(".dictionary-entry__definition");
    expect(definition.textContent).toBe("negrita");
    expect(dom.results.querySelector("img")).toBeNull();
    expect(dom.results.querySelector("script")).toBeNull();
    expect(dom.results.querySelector(".dictionary-entry__source").textContent).toContain(
      "Español de prueba",
    );

    dom.searchInput.value = "inexistente";
    dom.searchForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    expect(dom.results.querySelector(".dictionary-empty__title").textContent).toBe(
      "Sin resultados para «inexistente»",
    );
  });

  it("lookup abre el panel y consulta la palabra seleccionada", async () => {
    setup();
    await flush();
    await controller.importFiles([makeDictionaryFile()]);
    controller.close();
    expect(dom.root.hidden).toBe(true);

    await controller.lookup("canción");
    expect(dom.root.hidden).toBe(false);
    expect(dom.searchInput.value).toBe("canción");
    expect(dom.results.querySelector(".dictionary-entry__term").textContent).toBe("canción");
    expect(dom.results.querySelector(".dictionary-entry__definition").textContent).toBe(
      "Composición musical",
    );

    await controller.lookup("   ");
    expect(dom.results.querySelector(".dictionary-empty__title").textContent).toBe(
      "Consulta tus diccionarios",
    );
  });

  it("desactiva, reactiva y elimina diccionarios desde la lista de instalados", async () => {
    setup();
    await flush();
    await controller.importFiles([makeDictionaryFile()]);
    await controller.lookup("perro");

    dom.installed.querySelector(".dictionary-installed__toggle").click();
    await flush();
    const disabledToggle = dom.installed.querySelector(".dictionary-installed__toggle");
    expect(disabledToggle.getAttribute("aria-pressed")).toBe("false");
    expect(disabledToggle.textContent).toBe("Activar");
    expect(dom.summary.textContent).toContain("0 activos");
    expect(dom.status.textContent).toContain("desactivado");
    expect(dom.results.textContent).toContain("No hay diccionarios activos");

    disabledToggle.click();
    await flush();
    expect(dom.installed.querySelector(".dictionary-installed__toggle").textContent).toBe(
      "Desactivar",
    );
    expect(dom.results.querySelector(".dictionary-entry__term").textContent).toBe("perro");

    confirmAction.mockReturnValueOnce(false);
    dom.installed.querySelector(".dictionary-installed__remove").click();
    await flush();
    expect(confirmAction).toHaveBeenCalledWith("¿Eliminar el diccionario «Español de prueba»?");
    expect(controller.getState().dictionaries).toHaveLength(1);

    confirmAction.mockReturnValueOnce(true);
    dom.installed.querySelector(".dictionary-installed__remove").click();
    await flush();
    expect(controller.getState().dictionaries).toEqual([]);
    expect(dom.summary.textContent).toBe("Sin diccionarios instalados");
    expect(dom.status.textContent).toContain("eliminado");
    expect(dom.results.textContent).toContain("No hay diccionarios activos");
  });

  it("muestra errores de importación en el estado sin romper la interfaz", async () => {
    setup();
    await flush();
    const result = await controller.importFiles([
      new File(["contenido"], "archivo.xyz", { type: "application/octet-stream" }),
    ]);
    expect(result).toBeNull();
    expect(controller.getState().dictionaries).toEqual([]);
    expect(dom.status.dataset.state).toBe("error");
    expect(dom.status.textContent).toContain("no admitido");
  });

  it("muestra el botón Escuchar y lee solo la consulta actual del panel", async () => {
    const onSpeak = vi.fn();
    setup({}, { onSpeak });
    await flush();
    expect(dom.listen.hidden).toBe(false);
    expect(dom.listen.disabled).toBe(true);

    await controller.importFiles([makeDictionaryFile()]);
    dom.searchInput.value = "canción";
    dom.searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.listen.disabled).toBe(false);

    dom.searchForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();
    dom.listen.click();
    expect(onSpeak).toHaveBeenLastCalledWith("canción");

    dom.searchInput.value = "perro";
    dom.searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    dom.listen.click();
    expect(onSpeak).toHaveBeenLastCalledWith("perro");

    dom.searchInput.value = "";
    dom.searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dom.listen.disabled).toBe(true);
  });

  it("oculta el botón Escuchar si no hay lector disponible", async () => {
    setup();
    await flush();
    expect(dom.listen.hidden).toBe(true);
    expect(dom.listen.disabled).toBe(true);
  });

  it("abre el popup flotante con audio del término y cierre con icono", async () => {
    const onSpeak = vi.fn();
    setup({}, { onSpeak });
    await flush();
    await controller.importFiles([makeDictionaryFile()]);

    const anchorRect = { left: 100, top: 100, width: 80, height: 18, right: 180, bottom: 118 };
    await controller.lookupPopup("canción", { anchorRect });

    const popup = document.querySelector(".dictionary-float");
    expect(popup).not.toBeNull();
    expect(popup.hidden).toBe(false);
    expect(popup.querySelector(".dictionary-entry__term").textContent).toBe("canción");
    expect(popup.querySelector('[data-icon="close"]')).not.toBeNull();

    const listen = popup.querySelector(".dictionary-float__listen");
    expect(listen.hidden).toBe(false);
    expect(listen.disabled).toBe(false);
    expect(listen.querySelector('[data-icon="listen"]')).not.toBeNull();
    listen.click();
    expect(onSpeak).toHaveBeenCalledWith("canción");

    popup.querySelector(".dictionary-float__close").click();
    expect(popup.hidden).toBe(true);

    await controller.lookupPopup("perro", { anchorRect });
    expect(popup.hidden).toBe(false);
    popup.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(popup.hidden).toBe(true);

    await controller.lookupPopup("canción", { anchorRect });
    expect(popup.hidden).toBe(false);
    popup.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup.hidden).toBe(false);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup.hidden).toBe(true);
  });

  it("reutiliza el resultado de resolveLookup en el popup sin consultar dos veces", async () => {
    const { service } = setup();
    await flush();
    await controller.importFiles([makeDictionaryFile()]);
    const lookupSpy = vi.spyOn(service, "lookup");

    const anchorRect = { left: 100, top: 100, width: 80, height: 18, right: 180, bottom: 118 };
    const resolved = await controller.resolveLookup("canción");
    expect(resolved.results[0].term).toBe("canción");
    await controller.lookupPopup("canción", { anchorRect });

    expect(lookupSpy).toHaveBeenCalledTimes(1);
    const popup = document.querySelector(".dictionary-float");
    expect(popup.hidden).toBe(false);
    expect(popup.querySelector(".dictionary-entry__term").textContent).toBe("canción");

    const resolvedToken = await controller.resolveLookup("el perro");
    expect(resolvedToken.matchedQuery).toBe("perro");
    await controller.lookupPopup("perro", { anchorRect });
    expect(lookupSpy).toHaveBeenCalledTimes(2);
    expect(popup.querySelector(".dictionary-entry__term").textContent).toBe("perro");
  });

  it("lee archivos desde el input de importación", async () => {
    setup();
    await flush();
    Object.defineProperty(dom.fileInput, "files", {
      configurable: true,
      value: [makeDictionaryFile()],
    });
    dom.fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    await flush();
    expect(controller.getState().dictionaries).toHaveLength(1);
    expect(dom.installed.textContent).toContain("Español de prueba");
  });
});
