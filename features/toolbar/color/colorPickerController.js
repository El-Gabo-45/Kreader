import { COLORIS_OPTIONS } from "../../../shared/ui/colorisOptions.js";
import { setColor } from "../../../shared/state/viewerState.js";
import {
  mapInputsToContainers,
  confirmCustomColor,
  applyInputColor,
  restoreCustomColors,
} from "./customColorManager.js";

const DEFAULT_COLOR = "#000000";

export function createColorPickerController({ inputs }) {
  const containerMap = mapInputsToContainers(inputs);

  let activeInput = null;
  let pendingColor = null;

  initInputs(inputs);
  restoreCustomColors(containerMap);
  initColoris();
  initGlobalEvents();

  function initInputs(inputs) {
    inputs.forEach((input) => {
      input.addEventListener("click", () => {
        activeInput = input;
      });
      applyInputColor(input, DEFAULT_COLOR);
    });
  }

  function initColoris() {
    if (typeof Coloris !== "function") return;
    Coloris({
      el: ".toolbar__popup__customcolor-input",
      ...COLORIS_OPTIONS,
      defaultColor: DEFAULT_COLOR,
      onChange: handleColorChange,
    });
  }

  function initGlobalEvents() {
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleKeydown);
  }

  function handleColorChange(color, input) {
    // Coloris usa un onChange global: ignorar el selector de acento.
    if (input?.id === "settings-accent-input") return;
    pendingColor = color;
    applyInputColor(input, color);
    setColor(color);
  }

  function handleDocumentClick(e) {
    if (e.target.matches("#clr-close")) confirm();
  }

  function handleKeydown(e) {
    if (e.key === "Enter" && activeInput) confirm();
  }

  function confirm() {
    confirmCustomColor(activeInput, pendingColor, containerMap);
    pendingColor = null;
  }
}
