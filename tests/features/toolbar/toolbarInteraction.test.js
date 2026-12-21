import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { initPopups } from "../../../features/toolbar/popupController.js";
import { createToolbarController } from "../../../features/toolbar/toolbarController.js";
import { initColorSelection } from "../../../features/toolbar/color/colorSelectionController.js";
import { clearColorSelection } from "../../../features/toolbar/color/selectionColorBorder.js";
import { viewerState, setColors, setTool } from "../../../shared/state/viewerState.js";

function setupToolbar() {
  document.body.innerHTML = `
    <div class="toolbar">
      <div class="toolbar__button-wrapper">
        <button class="toolbar__button toolbar__button--highlight" aria-pressed="false"></button>
        <div class="toolbar__popup toolbar__popup--highlight">
          <button class="toolbar__popup__color" aria-label="Yellow">
            <svg><circle cx="12" cy="12" r="10" fill="#FFEE8C" /></svg>
          </button>
        </div>
      </div>
      <div class="toolbar__button-wrapper">
        <button class="toolbar__button toolbar__button--underline" aria-pressed="false"></button>
        <div class="toolbar__popup toolbar__popup--underline"></div>
      </div>
    </div>
  `;

  return {
    highlightBtn: document.querySelector(".toolbar__button--highlight"),
    underlineBtn: document.querySelector(".toolbar__button--underline"),
    highlightPopup: document.querySelector(".toolbar__popup--highlight"),
    underlinePopup: document.querySelector(".toolbar__popup--underline"),
  };
}

describe("toolbar highlight/underline interaction", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    setTool(null);
    setColors({ highlight: "#ffff00", underline: "#000000", default: "#ffff00" });
    clearColorSelection();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    clearColorSelection();
    setTool(null);
  });

  it("sigue activo y con brillo tras elegir color y se apaga al pulsar de nuevo", () => {
    const { highlightBtn, highlightPopup } = setupToolbar();
    initPopups();
    initColorSelection();
    createToolbarController({
      highlightBtn,
      underlineBtn: document.querySelector(".toolbar__button--underline"),
    });

    highlightBtn.click();
    expect(viewerState.tool).toBe("highlight");
    expect(highlightBtn.classList.contains("toolbar__button--active")).toBe(true);
    expect(highlightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(true);

    const colorButton = highlightPopup.querySelector(".toolbar__popup__color");
    colorButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    colorButton.click();

    expect(viewerState.tool).toBe("highlight");
    expect(viewerState.color).toBe("#FFEE8C");
    expect(highlightBtn.classList.contains("toolbar__button--active")).toBe(true);
    expect(highlightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(true);
    expect(colorButton.querySelector("svg").classList.contains("selected")).toBe(true);

    highlightBtn.click();
    expect(viewerState.tool).toBe(null);
    expect(highlightBtn.classList.contains("toolbar__button--active")).toBe(false);
    expect(highlightBtn.getAttribute("aria-pressed")).toBe("false");
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(false);
  });

  it("mantiene el toggle activo aunque los listeners se registren en otro orden", () => {
    const { highlightBtn, underlineBtn, highlightPopup } = setupToolbar();
    createToolbarController({ highlightBtn, underlineBtn });
    initPopups();

    highlightBtn.click();
    expect(viewerState.tool).toBe("highlight");
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(true);

    highlightBtn.click();
    expect(viewerState.tool).toBe(null);
    expect(highlightBtn.classList.contains("toolbar__button--active")).toBe(false);
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(false);
  });

  it("al cambiar de highlight a underline solo queda activo underline", () => {
    const { highlightBtn, underlineBtn, highlightPopup, underlinePopup } = setupToolbar();
    initPopups();
    createToolbarController({ highlightBtn, underlineBtn });

    highlightBtn.click();
    underlineBtn.click();

    expect(viewerState.tool).toBe("underline");
    expect(highlightBtn.classList.contains("toolbar__button--active")).toBe(false);
    expect(underlineBtn.classList.contains("toolbar__button--active")).toBe(true);
    expect(underlineBtn.getAttribute("aria-pressed")).toBe("true");
    expect(highlightPopup.classList.contains("toolbar__popup--visible")).toBe(false);
    expect(underlinePopup.classList.contains("toolbar__popup--visible")).toBe(true);
  });
});
