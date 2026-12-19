/**
 * features/toolbar/toolbarState.js - Estado de herramientas activas del toolbar.
 *
 * Separado de viewerState para evitar acoplamiento entre UI y estado global.
 * Solo gestiona qué herramienta está activa y sus clases CSS asociadas.
 */

let activeTool = null;
const activeButtons = new Set();

export function getActiveTool() {
  return activeTool;
}

export function setActiveTool(tool) {
  activeTool = tool;
}

export function clearActiveTool() {
  activeTool = null;
  activeButtons.clear();
}

export function addActiveButton(btn) {
  activeButtons.add(btn);
}

export function removeActiveButton(btn) {
  activeButtons.delete(btn);
}

export function getActiveButtons() {
  return Array.from(activeButtons);
}

export function reset() {
  activeTool = null;
  activeButtons.clear();
}

export function toggleButton(btn, toolName) {
  if (activeTool === toolName) {
    clearActiveTool();
    removeActiveButton(btn);
    return false;
  }

  setActiveTool(toolName);
  addActiveButton(btn);
  return true;
}
