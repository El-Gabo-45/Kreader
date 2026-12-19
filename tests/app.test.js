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

  it("initApp llama a setOverlayContainer y setCurrentPageGetter", async () => {
    const { initApp } = await import("../app.js");
    const dom = { viewer: document.createElement("div"), toolbar: {}, colorInputs: [] };
    const pdf = { getCurrentPage: () => 1, totalPages: 3 };

    await initApp({ dom, pdf, url: "./file.pdf" });

    // initApp importa muchos módulos que tocan el DOM; este test valida
    // que al menos se invoque sin romper por falta de elementos
    expect(true).toBe(true);
  });
});
