import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initDocumentSearch, searchTextInPopup } from "../../../features/epub/epubSearch.js";
import * as searchEngine from "../../../features/search/engine.js";
import { viewerState } from "../../../shared/state/viewerState.js";

describe("epubSearch", () => {
  let controller;

  beforeEach(() => {
    document.body.innerHTML = "";
    viewerState.tool = null;
  });

  afterEach(() => {
    controller?.destroy?.();
    controller = null;
    document.body.innerHTML = "";
    viewerState.tool = null;
    vi.restoreAllMocks();
  });

  function setup() {
    const input = document.createElement("input");
    input.className = "toolbar__popup__search-input";
    const nextBtn = document.createElement("button");
    nextBtn.className = "toolbar__popup__search-button--next";
    const prevBtn = document.createElement("button");
    prevBtn.className = "toolbar__popup__search-button--prev";
    const highlightBtn = document.createElement("button");
    highlightBtn.className = "toolbar__popup__search-button--highlight";
    const underlineBtn = document.createElement("button");
    underlineBtn.className = "toolbar__popup__search-button--underline";
    document.body.append(input, nextBtn, prevBtn, highlightBtn, underlineBtn);
    return { input, nextBtn, prevBtn, highlightBtn, underlineBtn };
  }

  it("mantiene el flujo de búsqueda PDF sobre textLayer", () => {
    const searchWords = vi.spyOn(searchEngine, "searchWords").mockReturnValue([]);
    const searchNext = vi.spyOn(searchEngine, "searchNext").mockImplementation(() => {});
    const searchPrev = vi.spyOn(searchEngine, "searchPrev").mockImplementation(() => {});
    const highlightMatches = vi
      .spyOn(searchEngine, "highlightMatches")
      .mockImplementation(() => {});
    const underlineMatches = vi
      .spyOn(searchEngine, "underlineMatches")
      .mockImplementation(() => {});
    const { input, nextBtn, prevBtn, highlightBtn, underlineBtn } = setup();
    const textLayer = document.createElement("div");
    controller = initDocumentSearch({ pdf: { type: "pdf" }, textLayer });

    input.value = "hola";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(searchWords).toHaveBeenCalledWith({ container: textLayer, word: "hola" });

    nextBtn.click();
    prevBtn.click();
    expect(searchNext).toHaveBeenCalledTimes(1);
    expect(searchPrev).toHaveBeenCalledTimes(1);

    highlightBtn.click();
    underlineBtn.click();
    expect(highlightMatches).toHaveBeenCalledWith({ color: expect.any(String) });
    expect(underlineMatches).toHaveBeenCalledWith({ color: expect.any(String) });
    expect(viewerState.tool).toBe(null);
  });

  it("delega la búsqueda EPUB, navegación y anotaciones en el renderer", () => {
    const searchWords = vi.spyOn(searchEngine, "searchWords").mockReturnValue([]);
    const { input, nextBtn, prevBtn, highlightBtn, underlineBtn } = setup();
    const pdf = {
      type: "epub",
      search: vi.fn(async () => []),
      searchNext: vi.fn(async () => null),
      searchPrev: vi.fn(async () => null),
      highlightSearchMatches: vi.fn(),
      underlineSearchMatches: vi.fn(),
    };
    controller = initDocumentSearch({ pdf, textLayer: document.createElement("div") });

    input.value = "magia";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(pdf.search).toHaveBeenCalledWith("magia");
    expect(searchWords).not.toHaveBeenCalled();

    nextBtn.click();
    prevBtn.click();
    expect(pdf.searchNext).toHaveBeenCalledTimes(1);
    expect(pdf.searchPrev).toHaveBeenCalledTimes(1);

    highlightBtn.click();
    underlineBtn.click();
    expect(pdf.highlightSearchMatches).toHaveBeenCalledWith({ color: expect.any(String) });
    expect(pdf.underlineSearchMatches).toHaveBeenCalledWith({ color: expect.any(String) });
    expect(viewerState.tool).toBe(null);
  });

  it("limpia los resultados PDF al cambiar de modo de vista", () => {
    const clearMatches = vi.spyOn(searchEngine, "clearMatches").mockImplementation(() => {});
    const resetActiveSearch = vi
      .spyOn(searchEngine, "resetActiveSearch")
      .mockImplementation(() => {});
    setup();
    controller = initDocumentSearch({
      pdf: { type: "pdf" },
      textLayer: document.createElement("div"),
    });

    document.dispatchEvent(new CustomEvent("kreader:view-mode", { detail: { type: "epub" } }));
    expect(clearMatches).toHaveBeenCalledTimes(1);
    expect(resetActiveSearch).toHaveBeenCalledTimes(1);
  });

  it("rellena el popup desde una selección y lanza la búsqueda", () => {
    const button = document.createElement("button");
    button.className = "toolbar__button--search";
    const popup = document.createElement("div");
    popup.className = "toolbar__popup toolbar__popup--search";
    const input = document.createElement("input");
    input.className = "toolbar__popup__search-input";
    popup.appendChild(input);
    document.body.append(button, popup);
    const pdf = {
      type: "epub",
      search: vi.fn(async () => []),
    };
    controller = initDocumentSearch({ pdf, textLayer: document.createElement("div") });

    expect(searchTextInPopup("texto elegido")).toBe(true);
    expect(popup.classList.contains("toolbar__popup--visible")).toBe(true);
    expect(input.value).toBe("texto elegido");
    expect(pdf.search).toHaveBeenCalledWith("texto elegido");

    button.disabled = true;
    expect(searchTextInPopup("otro")).toBe(false);
  });
});
