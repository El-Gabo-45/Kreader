/**
 * Portadas de la biblioteca: caché de blobs, URLs temporales y pintado de
 * miniaturas en las tarjetas y la sección de continuar leyendo.
 */

import { t } from "../../shared/i18n/index.js";
import { getCoverPalette } from "./libraryModel.js";
import { el } from "./libraryUiHelpers.js";

export function createLibraryCoverManager({ root, service, getState }) {
  const coverCache = new Map();

  function syncCoverCache() {
    const booksById = new Map(getState().books.map((book) => [book.id, book]));
    for (const [bookId, entry] of coverCache) {
      const book = booksById.get(bookId);
      if (!book?.coverUpdatedAt || String(book.coverUpdatedAt) !== entry.key) {
        if (entry.url && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(entry.url);
        }
        coverCache.delete(bookId);
      }
    }
  }

  function getCoverUrl(book) {
    if (!book.coverUpdatedAt) return null;
    const entry = coverCache.get(book.id);
    return entry && entry.key === String(book.coverUpdatedAt) ? entry.url : null;
  }

  function applyCoverToDom(bookId, url) {
    root.querySelectorAll(".library-cover").forEach((cover) => {
      if (cover.dataset.bookId !== bookId) return;
      let img = cover.querySelector(".library-cover__image");
      if (!img) {
        img = el("img", "library-cover__image");
        img.alt = "";
        img.decoding = "async";
        cover.append(img);
      }
      img.src = url;
      cover.classList.add("library-cover--image");
    });
  }

  async function ensureCover(book) {
    if (!book?.coverUpdatedAt) return;
    const key = String(book.coverUpdatedAt);
    if (coverCache.get(book.id)?.key === key) return;
    if (typeof URL?.createObjectURL !== "function") return;
    let blob = null;
    try {
      blob = await service.getCover(book.id);
    } catch {
      return;
    }
    if (!blob) return;
    if (coverCache.get(book.id)?.key === key) return;
    const url = URL.createObjectURL(blob);
    const previous = coverCache.get(book.id);
    if (previous?.url && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previous.url);
    }
    coverCache.set(book.id, { key, url });
    applyCoverToDom(book.id, url);
  }

  function createCover(book) {
    const cover = el("span", "library-cover");
    cover.dataset.bookId = book.id;

    const palette = getCoverPalette(book.title || book.fileName || t("library.bookDefault"));
    const fallback = el("span", "library-cover__fallback");
    fallback.style.setProperty("--cover-hue", palette.hue);
    fallback.style.setProperty("--cover-hue-2", palette.secondHue);
    fallback.append(
      el("span", "library-cover__initials", palette.initials),
      el("span", "library-cover__title", book.title || t("library.untitled")),
    );
    if (book.author) {
      fallback.append(el("span", "library-cover__author", book.author));
    }
    cover.append(fallback);

    const url = getCoverUrl(book);
    if (url) {
      const img = el("img", "library-cover__image");
      img.alt = "";
      img.decoding = "async";
      img.src = url;
      cover.classList.add("library-cover--image");
      cover.append(img);
    } else if (book.coverUpdatedAt) {
      void ensureCover(book).catch(() => {});
    }
    return cover;
  }

  function destroy() {
    for (const entry of coverCache.values()) {
      if (entry.url && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(entry.url);
      }
    }
    coverCache.clear();
  }

  return {
    syncCoverCache,
    getCoverUrl,
    applyCoverToDom,
    ensureCover,
    createCover,
    destroy,
  };
}
