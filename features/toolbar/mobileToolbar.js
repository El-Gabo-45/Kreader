/**
 * Hoja de herramientas móvil y botones compactos de la barra superior.
 *
 * En pantallas estrechas la barra principal conserva navegación, paginación,
 * biblioteca y un botón «Más herramientas». El resto de controles viven dentro
 * de `#toolbar-mobile-sheet` para no ocupar varias filas del visor.
 */

const OPEN_CLASS = "toolbar__mobile-sheet--visible";
const TOOLBAR_OPEN_CLASS = "toolbar--sheet-open";
const NESTED_PANEL_SELECTORS = [
  "#dictionary-panel",
  "#tts-panel",
  "#settings-panel",
  "#vocabulary-panel",
  "#flashcards-panel",
];

export function initMobileToolbar({ root = document } = {}) {
  const toolbar = root.querySelector(".toolbar");
  const sheet = root.querySelector("#toolbar-mobile-sheet");
  const toggleButton = root.querySelector("#toolbar-mobile-tools-btn");
  const closeButton = root.querySelector("#toolbar-mobile-close");
  const backdrop = root.querySelector(".toolbar__mobile-backdrop");
  const mobileLibraryButton = root.querySelector(".toolbar__button--mobile-library");
  const sheetContent = root.querySelector(".toolbar__mobile-sheet-content");
  const navigationTools = toolbar.querySelector(".toolbar__tools--navegation");
  const readingGroup = root.querySelector("#toolbar-mobile-reading");
  const editGroup = root.querySelector("#toolbar-mobile-edit");
  const navigationGroup = root.querySelector("#toolbar-mobile-navigation");

  if (
    !toolbar ||
    !sheet ||
    !toggleButton ||
    !sheetContent ||
    !navigationTools ||
    !readingGroup ||
    !editGroup ||
    !navigationGroup
  ) {
    return { open: () => {}, close: () => {}, isOpen: () => false, destroy: () => {} };
  }

  const navigationButton = toolbar.querySelector(".toolbar__button-wrapper--navigation");
  const secondaryTools = toolbar.querySelector(".toolbar__tools--secondary");
  const primaryTools = toolbar.querySelector(".toolbar__tools--primary");
  const pageExtra = sheetContent.querySelector(".toolbar__tools--page-extra");
  const movableElements = [navigationButton, secondaryTools, primaryTools].filter(Boolean);
  const originalPositions = movableElements.map((element) => ({
    element,
    parent: element.parentElement,
    nextSibling: element.nextSibling,
  }));
  const pageToolNodes = [...navigationTools.children].slice(4);
  let compactLayout = false;
  const mobileGroups = [...sheet.querySelectorAll(".toolbar__mobile-group")];
  mobileGroups.forEach((group) => {
    group.open = false;
  });

  function onGroupToggle(event) {
    const openedGroup = event.currentTarget;
    if (!openedGroup.open) return;
    mobileGroups.forEach((group) => {
      if (group !== openedGroup) group.open = false;
    });
  }

  const getById = (id) => root.querySelector(`#${id}`) ?? document.getElementById(id);

  function isOpen() {
    return sheet.classList.contains(OPEN_CLASS);
  }

  function syncExpanded(open) {
    toggleButton.setAttribute("aria-expanded", String(open));
    sheet.setAttribute("aria-hidden", String(!open));
  }

  function useCompactLayout() {
    if (compactLayout) return;
    if (navigationButton) navigationGroup.append(navigationButton);
    if (secondaryTools) readingGroup.append(secondaryTools);
    if (primaryTools) editGroup.append(primaryTools);
    pageToolNodes.forEach((node) => pageExtra?.append(node));
    compactLayout = true;
  }

  function restoreWideLayout() {
    if (!compactLayout) return;
    [...originalPositions].reverse().forEach(({ element, parent, nextSibling }) => {
      if (nextSibling?.parentElement === parent) parent.insertBefore(element, nextSibling);
      else parent.append(element);
    });
    pageToolNodes.forEach((node) => navigationTools.append(node));
    compactLayout = false;
  }

  function closeVisibleToolbarPopups() {
    sheet.querySelectorAll(".toolbar__popup--visible").forEach((popup) => {
      popup.classList.remove("toolbar__popup--visible");
    });
    root.querySelectorAll(".toolbar__popup--visible").forEach((popup) => {
      if (popup !== sheet) popup.classList.remove("toolbar__popup--visible");
    });
  }

  function closeNestedPanels() {
    const closeButtons = [
      "#dictionary-close",
      "#tts-close",
      "#settings-close",
    ];
    for (const selector of closeButtons) {
      const button = root.querySelector(selector);
      const panel = button?.closest("[hidden]");
      if (button && !panel) button.click?.();
    }
    const vocabPanel = getById("vocabulary-panel");
    if (vocabPanel && !vocabPanel.hidden) {
      vocabPanel.querySelector(".settings-icon-button")?.click?.();
    }
    const flashcardsPanel = getById("flashcards-panel");
    if (flashcardsPanel && !flashcardsPanel.hidden) {
      flashcardsPanel.querySelector(".settings-icon-button")?.click?.();
    }
  }

  function hasOpenNestedOverlay() {
    if (root.querySelector(".toolbar__popup--visible")) return true;
    for (const selector of NESTED_PANEL_SELECTORS) {
      const panel = root.querySelector(selector);
      if (panel && !panel.hasAttribute("hidden") && panel.hidden !== true) return true;
    }
    return false;
  }

  function open() {
    if (isOpen()) return;
    // Cierra popups del menú que pudieran quedar detrás de la hoja.
    const sidebarButton = root.querySelector(".toolbar__button--sidebar");
    if (root.querySelector(".toolbar__popup--navigation.toolbar__popup--visible")) {
      sidebarButton?.click?.();
    }
    sheet.scrollTop = 0;
    sheet.classList.add(OPEN_CLASS);
    toolbar.classList.add(TOOLBAR_OPEN_CLASS);
    syncExpanded(true);
    closeButton?.focus();
  }

  function close({ keepNested = false, restoreFocus = false } = {}) {
    if (!isOpen()) return;
    if (!keepNested) {
      closeVisibleToolbarPopups();
      closeNestedPanels();
    }
    sheet.classList.remove(OPEN_CLASS);
    toolbar.classList.remove(TOOLBAR_OPEN_CLASS);
    syncExpanded(false);
    if (restoreFocus) toggleButton.focus();
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  function onToggleClick(event) {
    event?.stopPropagation?.();
    toggle();
  }

  function onCloseClick() {
    close({ restoreFocus: true });
  }

  function onBackdropClick() {
    close({ restoreFocus: true });
  }

  function onMobileLibraryClick() {
    close();
    const libraryButton = root.querySelector(".toolbar__button--library");
    libraryButton?.click?.();
  }

  function onDocumentKeyDown(event) {
    if (event.key !== "Escape" || !isOpen()) return;
    // Deja que los paneles y popups internos gestionen Escape primero.
    if (hasOpenNestedOverlay()) return;
    close({ restoreFocus: true });
  }

  function onMediaChange() {
    if (mediaQuery?.matches) useCompactLayout();
    else {
      close({ keepNested: true });
      restoreWideLayout();
    }
  }

  const mediaQuery =
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia("(max-width: 760px)")
      : null;

  if (mediaQuery?.matches) useCompactLayout();
  toggleButton.setAttribute("aria-expanded", "false");
  sheet.setAttribute("aria-hidden", "true");
  toggleButton.addEventListener("click", onToggleClick);
  closeButton?.addEventListener("click", onCloseClick);
  backdrop?.addEventListener("click", onBackdropClick);
  mobileLibraryButton?.addEventListener("click", onMobileLibraryClick);
  mobileGroups.forEach((group) => group.addEventListener("toggle", onGroupToggle));
  document.addEventListener("keydown", onDocumentKeyDown, true);
  mediaQuery?.addEventListener?.("change", onMediaChange);

  return {
    open,
    close,
    toggle,
    isOpen,
    destroy() {
      toggleButton.removeEventListener("click", onToggleClick);
      closeButton?.removeEventListener("click", onCloseClick);
      backdrop?.removeEventListener("click", onBackdropClick);
      mobileLibraryButton?.removeEventListener("click", onMobileLibraryClick);
      mobileGroups.forEach((group) => group.removeEventListener("toggle", onGroupToggle));
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      mediaQuery?.removeEventListener?.("change", onMediaChange);
      close();
      restoreWideLayout();
    },
  };
}
