/**
 * features/toolbar/toolbarUI.js - Manipulación de UI del toolbar.
 *
 * Responsabilidades:
 *   - Añadir/quitar clases CSS de botones activos
 *   - Gestionar eventos de clic y teclado
 *   - Detectar clics fuera del toolbar para desactivar herramientas
 *
 * No gestiona estado de aplicación, solo refleja el estado en el DOM.
 */

const ACTIVE_CLASS = "toolbar__button--active"

export function setupButtonClick(btn, onToggle) {
  btn.addEventListener("click", (e) => {
    e.stopPropagation()
    onToggle(e)
  })
}

export function setButtonActive(btn, isActive) {
  btn.classList.toggle(ACTIVE_CLASS, isActive)
}

export function setupGlobalClickHandler(excludeSelectors, onOutsideClick) {
  document.addEventListener("click", (e) => {
    if (!e.target || typeof e.target.closest !== "function") return
    if (excludeSelectors.some(sel => e.target.closest(sel))) return
    onOutsideClick(e)
  })
}

export function setupEscapeHandler(onEscape) {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") onEscape()
  })
}

export function deactivateButtons(buttons) {
  buttons.forEach(btn => btn.classList.remove(ACTIVE_CLASS))
}