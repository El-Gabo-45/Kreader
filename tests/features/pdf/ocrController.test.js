import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initOCRController } from "../../../features/pdf/ocrController.js";

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setupDom() {
  document.body.innerHTML = `
    <div class="toolbar__ocr-controls">
      <button id="pdf-ocr-btn" type="button">OCR</button>
      <span class="toolbar__ocr-language" hidden>Japonés, chino, inglés y 46 idiomas latinos</span>
      <span id="pdf-ocr-status"></span>
    </div>
  `;
}

function createPdf(runOCR) {
  return {
    totalPages: 10,
    getCurrentPage: () => 2,
    runOCR,
  };
}

describe("ocrController", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("mantiene el idioma oculto hasta pulsar OCR y lo oculta al terminar", async () => {
    setupDom();
    const deferred = createDeferred();
    const runOCR = vi.fn((page) =>
      page === 2 ? deferred.promise : Promise.resolve({ repaired: true, lineCount: 2 }),
    );
    const button = document.getElementById("pdf-ocr-btn");
    const language = document.querySelector(".toolbar__ocr-language");
    const status = document.getElementById("pdf-ocr-status");

    initOCRController({ pdf: createPdf(runOCR) });
    expect(language.hidden).toBe(true);

    button.click();
    expect(language.hidden).toBe(false);
    expect(button.disabled).toBe(true);
    expect(status.textContent).toContain("Preparando OCR · página 2");
    expect(runOCR).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );

    deferred.resolve({ repaired: true, lineCount: 4 });
    await vi.waitFor(() => expect(button.disabled).toBe(false));

    expect(runOCR).toHaveBeenCalledTimes(2);
    expect(runOCR).toHaveBeenLastCalledWith(
      3,
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );
    expect(language.hidden).toBe(true);
    expect(status.textContent).toContain("OCR reconstruyó 6 líneas de texto");
    expect(status.getAttribute("data-state")).toBe("success");
  });

  it("solo procesa la página actual cuando ya es la última", async () => {
    setupDom();
    const runOCR = vi.fn(async () => ({ repaired: true, lineCount: 3 }));
    const button = document.getElementById("pdf-ocr-btn");
    const pdf = createPdf(runOCR);
    pdf.totalPages = 2;

    initOCRController({ pdf });
    button.click();

    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(runOCR).toHaveBeenCalledTimes(1);
    expect(runOCR).toHaveBeenCalledWith(2, expect.any(Object));
    expect(document.getElementById("pdf-ocr-status").textContent).toContain(
      "OCR reconstruyó 3 líneas de texto",
    );
  });

  it("vuelve a ocultar el idioma cuando OCR falla", async () => {
    setupDom();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const runOCR = vi.fn(() => Promise.reject(new Error("sin modelos")));
    const button = document.getElementById("pdf-ocr-btn");
    const language = document.querySelector(".toolbar__ocr-language");
    const status = document.getElementById("pdf-ocr-status");

    initOCRController({ pdf: createPdf(runOCR) });
    button.click();
    expect(language.hidden).toBe(false);

    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(language.hidden).toBe(true);
    expect(status.textContent).toContain("OCR falló: sin modelos");
    expect(status.getAttribute("data-state")).toBe("error");
  });
});
