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
    const runOCR = vi.fn(() => deferred.promise);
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

    expect(language.hidden).toBe(true);
    expect(status.textContent).toContain("OCR reconstruyó 4 líneas de texto");
    expect(status.getAttribute("data-state")).toBe("success");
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
