/**
 * Estado visual de la biblioteca: mensajes de estado, avisos/banners con
 * acción opcional y bloqueo de botones durante operaciones largas.
 */

export function createLibraryFeedback({ root, elements, view }) {
  let bannerState = null;
  let bannerActionHandler = null;

  function setStatus(text, busy = false) {
    if (!elements.status) return;
    elements.status.textContent = text || "";
    elements.status.hidden = !text;
    elements.status.dataset.busy = busy ? "true" : "false";
  }

  function renderBanner() {
    if (!elements.banner) return;
    if (!bannerState) {
      elements.banner.hidden = true;
      elements.banner.className = "library-banner";
      return;
    }
    elements.banner.className = `library-banner library-banner--${bannerState.type}`;
    elements.banner.hidden = false;
    if (elements.bannerText) elements.bannerText.textContent = bannerState.text;
    if (elements.bannerAction) {
      const action = bannerState.action;
      elements.bannerAction.hidden = !action;
      elements.bannerAction.textContent = action?.label || "";
      bannerActionHandler = typeof action?.handler === "function" ? action.handler : null;
    }
  }

  function setBanner(type, text, action = null) {
    bannerState = text ? { type, text, action } : null;
    renderBanner();
  }

  function dismissBanner() {
    bannerState = null;
    bannerActionHandler = null;
    renderBanner();
  }

  function updateBusy() {
    const busy = Boolean(view.scanning);
    root.setAttribute("aria-busy", busy ? "true" : "false");
    for (const button of [elements.addFolder, elements.addFiles, elements.refresh]) {
      if (button) button.disabled = busy;
    }
    for (const button of elements.emptyActions) {
      if (button && button.dataset.emptyAction !== "clear-filters") {
        button.disabled = busy;
      }
    }
  }

  return {
    setStatus,
    renderBanner,
    setBanner,
    dismissBanner,
    updateBusy,
    getBannerState: () => bannerState,
    getBannerActionHandler: () => bannerActionHandler,
  };
}
