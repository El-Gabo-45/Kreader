import { t } from "../../shared/i18n/index.js";

const ACTIVE_CLASS = "toolbar__button--active";
const VIEWER_GRAB_CLASS = "pdfviewer--grab";
const GRAB_LAYER_CLASS = "epub-grab-layer";
const GRAB_LAYER_DRAGGING_CLASS = "epub-grab-layer--dragging";

export function initGrab({ pdf } = {}) {
  const btn = document.querySelector(".toolbar__button--grab");
  if (!btn) return;

  const pdfviewer = document.querySelector(".pdfviewer");
  let isActive = false;
  let effect = null;

  function isEpubMode() {
    return Boolean(pdf?.type === "epub" || pdfviewer?.classList.contains("pdfviewer--epub"));
  }

  function setActive(next) {
    isActive = next;
    btn.classList.toggle(ACTIVE_CLASS, isActive);
    btn.setAttribute("aria-pressed", String(isActive));
    pdfviewer?.classList.toggle(VIEWER_GRAB_CLASS, isActive);

    if (isActive) {
      effect = enableGrab({ pdf, pdfviewer, isEpubMode });
    } else {
      effect?.cleanup();
      effect = null;
    }
    effect?.syncMode?.();
  }

  btn.addEventListener("click", () => setActive(!isActive));
  document.addEventListener("kreader:view-mode", () => {
    if (isActive) effect?.syncMode?.();
  });
}

function enableGrab({ pdf, pdfviewer, isEpubMode }) {
  if (!pdfviewer) {
    return { cleanup() {}, syncMode() {} };
  }

  const layer = ensureGrabLayer(pdfviewer);
  let pdfDrag = null;
  let epubDrag = null;

  function updateCursor() {
    if (isEpubMode()) {
      pdfviewer.style.cursor = "";
      return;
    }
    pdfviewer.style.cursor = pdfDrag?.dragging ? "grabbing" : "grab";
  }

  function onPdfMouseDown(e) {
    if (isEpubMode()) return;
    // Ignorar clicks en botones, inputs y popups
    if (e.target.closest?.(".toolbar")) return;
    if (e.target.closest?.(".toolbar__popup")) return;
    if (e.target.closest?.("button")) return;
    if (e.target.closest?.("input")) return;

    pdfDrag = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: pdfviewer.scrollLeft,
      scrollTop: pdfviewer.scrollTop,
    };
    updateCursor();
    e.preventDefault();
  }

  function onPdfMouseMove(e) {
    if (!pdfDrag?.dragging || isEpubMode()) return;
    const dx = e.clientX - pdfDrag.startX;
    const dy = e.clientY - pdfDrag.startY;
    pdfviewer.scrollLeft = pdfDrag.scrollLeft - dx;
    pdfviewer.scrollTop = pdfDrag.scrollTop - dy;
  }

  function onPdfMouseUp() {
    if (!pdfDrag?.dragging) return;
    pdfDrag.dragging = false;
    updateCursor();
  }

  function onPdfMouseLeave() {
    if (pdfDrag?.dragging) onPdfMouseUp();
  }

  function onEpubMouseDown(e) {
    if (!isEpubMode()) return;
    if (typeof e.button === "number" && e.button !== 0) return;

    epubDrag = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
    };
    layer.classList.add(GRAB_LAYER_DRAGGING_CLASS);
    const epubViewer = getEpubViewer(pdfviewer);
    if (epubViewer) epubViewer.style.transition = "none";
    e.preventDefault();
  }

  function onEpubMouseMove(e) {
    if (!epubDrag?.dragging || !isEpubMode()) return;
    const dx = e.clientX - epubDrag.startX;
    const dy = e.clientY - epubDrag.startY;
    epubDrag.dx = dx;
    epubDrag.dy = dy;
    const epubViewer = getEpubViewer(pdfviewer);
    if (epubViewer) {
      epubViewer.style.transform = `translate3d(${dx * 0.35}px, ${dy * 0.35}px, 0)`;
    }
  }

  function finishEpubDrag(shouldNavigate) {
    if (!epubDrag?.dragging) return;
    const { dx, dy } = epubDrag;
    epubDrag.dragging = false;
    epubDrag = null;
    layer.classList.remove(GRAB_LAYER_DRAGGING_CLASS);

    const epubViewer = getEpubViewer(pdfviewer);
    if (epubViewer) {
      epubViewer.style.transform = "";
      epubViewer.style.transition = "";
    }

    if (!shouldNavigate) return;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const horizontal = absX >= absY;
    const distance = horizontal ? absX : absY;
    const size = horizontal
      ? layer.clientWidth || pdfviewer.clientWidth || 0
      : layer.clientHeight || pdfviewer.clientHeight || 0;
    const threshold = Math.min(120, Math.max(48, size * 0.12));
    if (distance < threshold) return;

    const rtl = Boolean(pdf?.isRtl?.() || pdf?.getReadingDirection?.() === "rtl");
    const action = horizontal
      ? rtl
        ? dx > 0
          ? "next"
          : "prev"
        : dx < 0
          ? "next"
          : "prev"
      : dy < 0
        ? "next"
        : "prev";
    try {
      const result = pdf?.[action]?.();
      if (result && typeof result.catch === "function") {
        result.catch((error) => {
          console.warn(t("grab.turnError"), error);
        });
      }
    } catch (error) {
      console.warn(t("grab.turnError"), error);
    }
  }

  function onEpubMouseUp() {
    finishEpubDrag(true);
  }

  function onWindowBlur() {
    finishEpubDrag(false);
    onPdfMouseUp();
  }

  pdfviewer.addEventListener("mousedown", onPdfMouseDown);
  layer.addEventListener("mousedown", onEpubMouseDown);
  window.addEventListener("mousemove", onPdfMouseMove);
  window.addEventListener("mousemove", onEpubMouseMove);
  window.addEventListener("mouseup", onPdfMouseUp);
  window.addEventListener("mouseup", onEpubMouseUp);
  window.addEventListener("blur", onWindowBlur);
  pdfviewer.addEventListener("mouseleave", onPdfMouseLeave);

  return {
    syncMode: updateCursor,
    cleanup() {
      pdfDrag = null;
      finishEpubDrag(false);
      pdfviewer.removeEventListener("mousedown", onPdfMouseDown);
      layer.removeEventListener("mousedown", onEpubMouseDown);
      window.removeEventListener("mousemove", onPdfMouseMove);
      window.removeEventListener("mousemove", onEpubMouseMove);
      window.removeEventListener("mouseup", onPdfMouseUp);
      window.removeEventListener("mouseup", onEpubMouseUp);
      window.removeEventListener("blur", onWindowBlur);
      pdfviewer.removeEventListener("mouseleave", onPdfMouseLeave);
      pdfviewer.style.cursor = "";
      layer.classList.remove(GRAB_LAYER_DRAGGING_CLASS);
    },
  };
}

function ensureGrabLayer(pdfviewer) {
  let layer = pdfviewer.querySelector(`.${GRAB_LAYER_CLASS}`);
  if (!layer) {
    layer = document.createElement("div");
    layer.className = GRAB_LAYER_CLASS;
    layer.setAttribute("aria-hidden", "true");
    pdfviewer.appendChild(layer);
  }
  return layer;
}

function getEpubViewer(pdfviewer) {
  return pdfviewer.querySelector("#epub-viewer");
}
