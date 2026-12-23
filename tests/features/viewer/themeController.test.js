import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initTheme } from "../../../features/viewer/themeController.js";
import { loadAppSettings, saveAppSettings } from "../../../shared/storage/appSettings.js";

function mountThemeDom() {
  document.body.innerHTML = "";
  const btn = document.createElement("button");
  btn.className = "toolbar__button--themeswitch";
  const moon = document.createElement("span");
  moon.id = "moon";
  const sun = document.createElement("span");
  sun.id = "sun";
  document.body.appendChild(btn);
  document.body.appendChild(moon);
  document.body.appendChild(sun);
  return { btn, moon, sun };
}

describe("themeController", () => {
  let btn, moon, sun;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    ({ btn, moon, sun } = mountThemeDom());
  });

  afterEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("data-theme");
    vi.restoreAllMocks();
  });

  it("aplica tema oscuro según prefers-color-scheme", () => {
    const mq = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    initTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(moon.style.display).toBe("none");
    expect(sun.style.display).toBe("block");
  });

  it("aplica tema claro si no prefiere oscuro", () => {
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    initTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(moon.style.display).toBe("block");
    expect(sun.style.display).toBe("none");
  });

  it("alternar tema al hacer clic en el botón", () => {
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    initTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    btn.click();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(mq.removeEventListener).toHaveBeenCalled();
  });

  it("no falla si no hay botón", () => {
    document.body.innerHTML = "";
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    expect(() => initTheme()).not.toThrow();
  });

  it("restaura el tema guardado aunque el sistema prefiera lo contrario", () => {
    saveAppSettings({ theme: "dark" });
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    const theme = initTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(moon.style.display).toBe("none");
    expect(sun.style.display).toBe("block");
    theme.destroy();
  });

  it("persiste el tema al alternar y lo reaplica tras recargar", () => {
    const mq = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.spyOn(window, "matchMedia").mockReturnValue(mq);
    const first = initTheme();
    btn.click();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(loadAppSettings().theme).toBe("dark");
    first.destroy();

    // Simula una recarga completa: nuevo DOM y nueva inicialización.
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("data-theme");
    ({ btn, moon, sun } = mountThemeDom());
    const second = initTheme();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(loadAppSettings().theme).toBe("dark");
    second.destroy();
  });
});
