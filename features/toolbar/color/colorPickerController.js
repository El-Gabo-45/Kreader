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
  let lastColor = DEFAULT_COLOR;

  initInputs(inputs);
  restoreCustomColors(containerMap);
  initGlobalEvents();

  function initInputs(inputList) {
    inputList.forEach((input) => {
      input.addEventListener("click", () => {
        activeInput = input;
      });
      input.addEventListener("input", () => {
        activeInput = input;
        handleColorChange(input.value, input);
      });
      input.addEventListener("change", () => {
        activeInput = input;
        handleColorChange(input.value, input);
        confirm();
      });
      applyInputColor(input, lastColor);
    });
  }

  function initGlobalEvents() {
    document.addEventListener("keydown", handleKeydown);
  }

  function handleColorChange(color, input) {
    if (!input || !color) return;
    pendingColor = color;
    lastColor = color;
    applyInputColor(input, color);
    setColor(color);
  }

  function handleKeydown(e) {
    if (e.key === "Enter" && activeInput) confirm();
  }

  function confirm() {
    if (!activeInput) return;
    confirmCustomColor(activeInput, pendingColor || lastColor, containerMap);
    pendingColor = null;
  }
}
