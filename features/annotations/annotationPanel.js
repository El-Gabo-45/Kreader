/**
 * features/annotations/annotationPanel.js - Menú desplegable de anotaciones.
 *
 * Lista las anotaciones guardadas agrupadas por capítulo (EPUB) o página (PDF),
 * permite filtrar/buscar, navegar a la anotación al pulsarla y eliminarla.
 */

import {
  filterAnnotationEntries,
  getAnnotationDisplayText,
  getAnnotationTypeLabel,
  groupAnnotationsByChapter,
} from "./annotationPanelModel.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";

const VISIBLE_CLASS = "toolbar__popup--visible";
const FILTER_ACTIVE_CLASS = "toolbar__popup__annotations-filter--active";

export function initAnnotationPanel({ pdf, openPage } = {}) {
  const button = document.querySelector(".toolbar__button--annotations");
  const popup = document.querySelector(".toolbar__popup--annotations");
  if (!button || !popup) return null;

  const list = ensureList(popup);
  const empty = ensureEmpty(popup);
  const searchInput = popup.querySelector(".toolbar__popup__annotations-search");
  const filters = Array.from(popup.querySelectorAll(".toolbar__popup__annotations-filter"));

  let activeFilter = "all";
  let query = "";

  function getDocType() {
    return pdf?.type === "epub" ? "epub" : "pdf";
  }

  function syncExpanded() {
    button.setAttribute("aria-expanded", String(popup.classList.contains(VISIBLE_CLASS)));
  }

  function closePopup() {
    popup.classList.remove(VISIBLE_CLASS);
    syncExpanded();
  }

  function render() {
    const raw = pdf?.getAnnotations?.() ?? [];
    const filtered = filterAnnotationEntries(raw, {
      tool: activeFilter,
      query,
    });
    const groups = groupAnnotationsByChapter(filtered, { type: getDocType() });

    list.replaceChildren();
    if (empty) {
      empty.hidden = groups.length > 0;
      empty.textContent = t("annotations.empty");
    }

    for (const group of groups) {
      const groupEl = document.createElement("section");
      groupEl.className = "annotation-group";
      groupEl.dataset.groupKey = group.key;

      const heading = document.createElement("h3");
      heading.className = "annotation-group__title";
      heading.textContent = group.label;
      groupEl.appendChild(heading);

      for (const annotation of group.entries) {
        groupEl.appendChild(renderEntry(annotation));
      }
      list.appendChild(groupEl);
    }
  }

  function renderEntry(annotation) {
    const item = document.createElement("div");
    item.className = "annotation-item";
    item.setAttribute("role", "listitem");

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "annotation-item__main";
    openButton.dataset.tool = annotation.tool || "highlight";

    const color = document.createElement("span");
    color.className = `annotation-item__color annotation-item__color--${annotation.tool || "highlight"}`;
    color.style.backgroundColor = annotation.color || "";
    color.setAttribute("aria-hidden", "true");

    const content = document.createElement("span");
    content.className = "annotation-item__content";

    const text = document.createElement("span");
    text.className = "annotation-item__text";
    text.textContent = getAnnotationDisplayText(annotation);

    const meta = document.createElement("span");
    meta.className = "annotation-item__meta";
    meta.textContent = getAnnotationTypeLabel(annotation);

    content.append(text, meta);
    openButton.append(color, content);
    openButton.addEventListener("click", (event) => {
      event.stopPropagation();
      navigateTo(annotation);
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "annotation-item__delete";
    deleteButton.setAttribute("aria-label", t("annotations.delete"));
    deleteButton.title = t("annotations.delete");
    deleteButton.textContent = "×";
    deleteButton.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        await pdf?.deleteAnnotation?.(annotation);
      } catch (error) {
        console.warn(t("annotations.deleteError"), error);
      }
      render();
    });

    item.append(openButton, deleteButton);
    return item;
  }

  async function navigateTo(annotation) {
    closePopup();
    try {
      if (getDocType() === "epub") {
        await pdf?.goToAnnotation?.(annotation);
        return;
      }
      const page = Number(annotation.page);
      if (Number.isFinite(page) && page >= 1) {
        if (typeof openPage === "function") {
          openPage(Math.round(page));
          return;
        }
        if (typeof pdf?.renderPage === "function") {
          await pdf.renderPage(Math.round(page));
          return;
        }
      }
      await pdf?.goToAnnotation?.(annotation);
    } catch (error) {
      console.warn(t("annotations.navigateError"), error);
    }
  }

  function setFilter(nextFilter) {
    activeFilter = nextFilter || "all";
    for (const filterButton of filters) {
      const isActive = (filterButton.dataset.filter || "all") === activeFilter;
      filterButton.classList.toggle(FILTER_ACTIVE_CLASS, isActive);
      filterButton.setAttribute("aria-pressed", String(isActive));
    }
    render();
  }

  for (const filterButton of filters) {
    filterButton.addEventListener("click", (event) => {
      event.stopPropagation();
      setFilter(filterButton.dataset.filter || "all");
    });
  }

  searchInput?.addEventListener("input", () => {
    query = searchInput.value || "";
    render();
  });

  button.addEventListener("click", () => {
    syncExpanded();
    if (popup.classList.contains(VISIBLE_CLASS)) render();
  });

  document.addEventListener("mousedown", (event) => {
    if (popup.contains(event.target) || button.contains(event.target)) return;
    syncExpanded();
  });

  document.addEventListener("kreader:annotations-changed", render);
  const unsubscribeLocale = onLocaleChanged(render);

  render();
  syncExpanded();

  return {
    render,
    close: closePopup,
    destroy() {
      unsubscribeLocale?.();
      document.removeEventListener("kreader:annotations-changed", render);
    },
  };
}

function ensureList(popup) {
  let list = popup.querySelector(".toolbar__popup__annotations-list");
  if (!list) {
    list = document.createElement("div");
    list.className = "toolbar__popup__annotations-list";
    list.setAttribute("role", "list");
    popup.appendChild(list);
  }
  if (!list.hasAttribute("role")) list.setAttribute("role", "list");
  return list;
}

function ensureEmpty(popup) {
  let empty = popup.querySelector(".toolbar__popup__annotations-empty");
  if (!empty) {
    empty = document.createElement("p");
    empty.className = "toolbar__popup__annotations-empty";
    empty.textContent = t("annotations.empty");
    popup.appendChild(empty);
  }
  return empty;
}
