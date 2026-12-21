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

const ACTIVE_CLASS = "toolbar__button--active";

let globalClickHandler = null;

export function setupButtonClick(btn, onToggle) {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onToggle(e);
  });
}

export function setButtonActive(btn, isActive) {
  btn.classList.toggle(ACTIVE_CLASS, isActive);
  btn.setAttribute("aria-pressed", String(Boolean(isActive)));
}

export function setupGlobalClickHandler(excludeSelectors, onOutsideClick, excludeElements = []) {
  // Remover handler previo si existe (evitar múltiples listeners globales)
  if (globalClickHandler) {
    document.removeEventListener("click", globalClickHandler);
  }

  const handler = (e) => {
    // Si el target no tiene .closest (ej. click disparado en document),
    // se trata como clic fuera y se ejecuta el handler
    if (!e.target || typeof e.target.closest !== "function") {
      onOutsideClick(e);
      return;
    }
    // Verificar selectores CSS
    if (excludeSelectors.some((sel) => e.target.closest(sel))) return;
    // Verificar elementos DOM específicos (para tests sin contenedor .toolbar)
    if (excludeElements.some((el) => el && el.contains(e.target))) return;
    onOutsideClick(e);
  };

  document.addEventListener("click", handler);
  globalClickHandler = handler;
}

export function setupEscapeHandler(onEscape) {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") onEscape();
  });
}

export function deactivateButtons(buttons) {
  buttons.forEach((btn) => setButtonActive(btn, false));
}
