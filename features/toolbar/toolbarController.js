/**
 * features/toolbar/toolbarController.js - Orquestador del toolbar.
 *
 * Coordina entre:
 *   - toolbarState  → estado de herramientas activas
 *   - toolbarUI     → manipulación de DOM y eventos
 *   - viewerState   → estado global de la aplicación
 *
 * No contiene lógica de render directa, solo conecta capas.
 */

import { setTool } from "../../shared/state/viewerState.js"
import {
  getActiveTool, setActiveTool, clearActiveTool,
  addActiveButton, removeActiveButton, toggleButton,
  getActiveButtons, reset
} from "./toolbarState.js"
import {
  setupButtonClick, setButtonActive, setupGlobalClickHandler,
  setupEscapeHandler, deactivateButtons
} from "./toolbarUI.js"

export function createToolbarController({ highlightBtn, underlineBtn }) {

  if (!highlightBtn || !underlineBtn) return

  reset()

  const allButtons = document.querySelectorAll(
    ".toolbar__button--highlight, .toolbar__button--underline, .toolbar__button--grab, .toolbar__button--signature"
  )

  function deactivateAll() {
    clearActiveTool()
    deactivateButtons(allButtons)
    setTool(null)
  }

  // --- Highlight ---
  setupButtonClick(highlightBtn, () => {
    const wasToggled = toggleButton(highlightBtn, "highlight")
    setButtonActive(highlightBtn, wasToggled)
    setButtonActive(underlineBtn, false)
    removeActiveButton(underlineBtn)

    if (wasToggled) {
      setTool("highlight")
    } else {
      setTool(null)
    }
  })

  // --- Underline ---
  setupButtonClick(underlineBtn, () => {
    const wasToggled = toggleButton(underlineBtn, "underline")
    setButtonActive(underlineBtn, wasToggled)
    setButtonActive(highlightBtn, false)
    removeActiveButton(highlightBtn)

    if (wasToggled) {
      setTool("underline")
    } else {
      setTool(null)
    }
  })

  // --- Click fuera del toolbar desactiva todo ---
  setupGlobalClickHandler(
    [".toolbar", ".pdfviewer", ".clr-picker"],
    deactivateAll,
    Array.from(allButtons)
  )

  // --- Escape desactiva todo ---
  setupEscapeHandler(deactivateAll)
}