/**
 * Navegación y filtros de la biblioteca: paneles de fuentes, filtros,
 * colección activa, búsqueda y orden.
 */

const FILTERS = ["all", "reading", "favorites", "collections"];
const SORT_OPTIONS = ["recent", "title", "author", "progress", "added"];

export function createLibraryNavigation({
  view,
  elements,
  ui,
  renderAll,
  refreshIcons,
}) {
  function openSourcesPanel() {
    view.sourcesOpen = true;
    ui.renderPanels();
    refreshIcons();
    if (elements.sourcesPanel && typeof elements.sourcesPanel.scrollIntoView === "function") {
      try {
        elements.sourcesPanel.scrollIntoView({ block: "nearest" });
      } catch {
        // ignorar
      }
    }
  }

  function toggleSourcesPanel() {
    view.sourcesOpen = !view.sourcesOpen;
    ui.renderPanels();
    refreshIcons();
  }

  function setFilter(filter) {
    if (!FILTERS.includes(filter)) return;
    view.filter = filter;
    if (filter !== "collections") view.collectionId = null;
    ui.closeMenu();
    renderAll();
  }

  function selectCollection(collectionId) {
    if (view.filter === "collections" && view.collectionId === collectionId) {
      view.collectionId = null;
    } else {
      view.filter = "collections";
      view.collectionId = collectionId;
    }
    ui.closeMenu();
    renderAll();
  }

  function setSearch(value) {
    view.search = String(value ?? "");
    ui.renderFilters();
    ui.renderContinue();
    ui.renderGrid();
    refreshIcons();
  }

  function setSort(sort) {
    if (SORT_OPTIONS.includes(sort)) view.sort = sort;
    if (elements.sortSelect) elements.sortSelect.value = view.sort;
    ui.renderGrid();
    refreshIcons();
  }

  function clearFilters() {
    view.filter = "all";
    view.search = "";
    view.collectionId = null;
    if (elements.searchInput) elements.searchInput.value = "";
    renderAll();
  }

  return {
    openSourcesPanel,
    toggleSourcesPanel,
    setFilter,
    selectCollection,
    setSearch,
    setSort,
    clearFilters,
  };
}
