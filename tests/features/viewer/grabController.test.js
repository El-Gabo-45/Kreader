import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { initGrab } from "../../../features/viewer/grabController.js";

describe("grabController", () => {
  let btn, pdfviewer;

  beforeEach(() => {
    document.body.innerHTML = "";
    btn = document.createElement("button");
    btn.className = "toolbar__button--grab";
    pdfviewer = document.createElement("div");
    pdfviewer.className = "pdfviewer";
    document.body.appendChild(btn);
    document.body.appendChild(pdfviewer);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("activa/desactiva grab y añade/quita clase", () => {
    initGrab();
    expect(btn.classList.contains("toolbar__button--active")).toBe(false);

    btn.click();
    expect(btn.classList.contains("toolbar__button--active")).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(pdfviewer.style.cursor).toBe("grab");

    btn.click();
    expect(btn.classList.contains("toolbar__button--active")).toBe(false);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(pdfviewer.style.cursor).toBe("");
  });


  it("respeta RTL en EPUB al arrastrar horizontalmente", () => {
    pdfviewer.classList.add("pdfviewer--epub");
    pdfviewer.appendChild(document.createElement("div"));
    const pdf = {
      type: "epub",
      isRtl: () => true,
      next: vi.fn(async () => {}),
      prev: vi.fn(async () => {}),
    };
    initGrab({ pdf });
    btn.click();
    const layer = pdfviewer.querySelector(".epub-grab-layer");

    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 220, clientY: 100 }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.next).toHaveBeenCalledTimes(1);

    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 220, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY: 100 }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.prev).toHaveBeenCalledTimes(1);
  });

  it("no falla si no hay botón", () => {
    document.body.innerHTML = "";
    expect(() => initGrab()).not.toThrow();
  });

  it("en EPUB usa una capa de agarre para pasar y retroceder de página", () => {
    pdfviewer.classList.add("pdfviewer--epub");
    const epubViewer = document.createElement("div");
    epubViewer.id = "epub-viewer";
    pdfviewer.appendChild(epubViewer);
    const pdf = {
      type: "epub",
      next: vi.fn(async () => {}),
      prev: vi.fn(async () => {}),
    };

    initGrab({ pdf });
    btn.click();
    expect(btn.classList.contains("toolbar__button--active")).toBe(true);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    const layer = pdfviewer.querySelector(".epub-grab-layer");
    expect(layer).toBeTruthy();

    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 220, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY: 100 }),
    );
    expect(epubViewer.style.transform).toContain("translate3d");
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.next).toHaveBeenCalledTimes(1);
    expect(epubViewer.style.transform).toBe("");

    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 220, clientY: 100 }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.prev).toHaveBeenCalledTimes(1);

    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: 110, clientY: 100 }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.next).toHaveBeenCalledTimes(1);
    expect(pdf.prev).toHaveBeenCalledTimes(1);

    btn.click();
    layer.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX: 220, clientY: 100, button: 0 }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(pdf.next).toHaveBeenCalledTimes(1);
  });
});
