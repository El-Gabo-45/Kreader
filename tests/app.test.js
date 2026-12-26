import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";

vi.mock(
  "../features/search/engine.js",
  () => ({
    setOverlayContainer: vi.fn(),
    setCurrentPageGetter: vi.fn(),
    clearMatches: vi.fn(),
  }),
  { virtual: true },
);

describe("app (initApp wiring)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("initApp conecta el renderer con el estado compartido de búsqueda", async () => {
    const { initApp } = await import("../app.js");
    const { setOverlayContainer, setCurrentPageGetter } = await import(
      "../features/search/engine.js"
    );
    const dom = { viewer: document.createElement("div"), toolbar: {}, colorInputs: [] };
    const pdf = { getCurrentPage: () => 1, totalPages: 3 };

    await initApp({ dom, pdf, url: "./file.pdf" });

    expect(setOverlayContainer).toHaveBeenCalledWith(dom.viewer);
    expect(setCurrentPageGetter).toHaveBeenCalledWith(pdf.getCurrentPage);
  });
});
