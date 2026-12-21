import { describe, it, expect } from "vite-plus/test";
import { initPageController } from "../../../features/pdf/pageController.js";
import {
  clearActiveDocument,
  saveActiveReadingProgress,
  setActiveDocument,
} from "../../../shared/storage/readingProgress.js";

// pageController no exporta clamp, pero sí su lógica es fácil de testear
// mediante el comportamiento de clamp integrado. Extraemos la función
// lógica clave copiando su implementación para mantener el test puro.
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

describe("pageController clamp logic", () => {
  it("mantiene el valor dentro del rango", () => {
    expect(clamp(1, 1, 10)).toBe(1);
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(10, 1, 10)).toBe(10);
  });

  it("clampa al mínimo", () => {
    expect(clamp(0, 1, 10)).toBe(1);
    expect(clamp(-5, 1, 10)).toBe(1);
  });

  it("clampa al máximo", () => {
    expect(clamp(11, 1, 10)).toBe(10);
    expect(clamp(100, 1, 10)).toBe(10);
  });
});

function setupPageUi() {
  document.body.innerHTML = `
    <input class="toolbar__input--page" />
    <span class="toolbar__input__label"></span>
    <button class="toolbar__button--prev"></button>
    <button class="toolbar__button--next"></button>
  `;
  const pageInput = document.querySelector(".toolbar__input--page");
  const totalLabel = document.querySelector(".toolbar__input__label");
  return { pageInput, totalLabel };
}

describe("pageController restauración de página", () => {
  it("restaura la última página PDF desde localStorage", async () => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearActiveDocument();
    const { pageInput, totalLabel } = setupPageUi();
    localStorage.setItem("pdf_last_page", "3");
    const renderPage = async () => true;
    const pdf = {
      type: "pdf",
      totalPages: 5,
      renderPage,
    };

    initPageController({ pdf, totalPages: 5 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(pageInput.value).toBe("3");
    expect(totalLabel.textContent).toBe("/ 5");
    expect(localStorage.getItem("pdf_last_page")).toBe("3");
  });

  it("usa el progreso guardado por documento activo", async () => {
    document.body.innerHTML = "";
    localStorage.clear();
    const file = new File(["x"], "libro.pdf", { type: "application/pdf", lastModified: 5 });
    setActiveDocument(file, "pdf");
    saveActiveReadingProgress("pdf", { page: 4 });
    localStorage.setItem("pdf_last_page", "2");
    const { pageInput } = setupPageUi();
    const pdf = { type: "pdf", totalPages: 6, renderPage: async () => true };

    initPageController({ pdf, totalPages: 6 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(pageInput.value).toBe("4");
    clearActiveDocument();
  });

  it("mantiene la página restaurada del renderer EPUB", () => {
    document.body.innerHTML = "";
    localStorage.clear();
    clearActiveDocument();
    const { pageInput, totalLabel } = setupPageUi();
    const pdf = {
      type: "epub",
      totalPages: 4,
      getCurrentPage: () => 3,
    };

    initPageController({ pdf, totalPages: 4 });

    expect(pageInput.value).toBe("3");
    expect(totalLabel.textContent).toBe("/ 4");
  });
});
