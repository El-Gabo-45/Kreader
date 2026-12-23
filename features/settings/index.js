import { createSettingsController } from "./settingsController.js";

export function initSettings({
  root = document.getElementById("settings-panel"),
  ...options
} = {}) {
  return createSettingsController({ root, ...options });
}

export { createSettingsController } from "./settingsController.js";
