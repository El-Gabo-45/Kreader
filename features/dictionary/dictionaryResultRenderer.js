/**
 * Renderizado de resultados de consulta del diccionario (entradas, kanji,
 * estados vacíos y resúmenes) sin inyectar HTML de las definiciones.
 */

import { t, tCount } from "../../shared/i18n/index.js";
import { getFormatLabel } from "./dictionaryModel.js";
import { el } from "./dictionaryDom.js";

export function createDictionaryResultRenderer({ elements, refreshIcons, renderListenUi }) {
  function emptyState(title, text, extra = null) {
    const box = el("div", "dictionary-empty");
    const icon = el("span", "dictionary-empty__icon");
    icon.dataset.icon = "dictionary";
    icon.setAttribute("aria-hidden", "true");
    box.append(
      icon,
      el("h2", "dictionary-empty__title", title),
      el("p", "dictionary-empty__text", text),
    );
    if (extra) box.append(el("p", "dictionary-empty__hint", extra));
    return box;
  }

  function renderIdle() {
    const container = elements.results;
    if (!container) return;
    container.replaceChildren(
      emptyState(
        t("dictionary.promptTitle"),
        t("dictionary.promptText"),
        t("dictionary.formatsHint"),
      ),
    );
    renderListenUi();
    refreshIcons();
  }

  function renderLoading(text) {
    const container = elements.results;
    if (!container) return;
    container.replaceChildren(
      el("p", "dictionary-results__status", t("dictionary.searching", { text })),
    );
  }

  function formatMatchSummary(result) {
    const shown = result.matchedQuery || result.query;
    const searched = result.query;
    if (shown && searched && shown !== searched) {
      return tCount("dictionary.matchesWithQuery", result.total, {
        shown,
        searched,
      });
    }
    return tCount("dictionary.matchesBase", result.total, { shown });
  }

  function tagTitle(tag, tagMeta) {
    const notes = tagMeta?.[tag]?.notes;
    return typeof notes === "string" && notes ? notes : undefined;
  }

  function renderEntry(entry, tagMeta) {
    const article = el("article", "dictionary-entry");
    article.dataset.dictionaryId = entry.dictionaryId;
    article.dataset.entryId = entry.id;

    const head = el("header", "dictionary-entry__head");
    head.append(el("h3", "dictionary-entry__term", entry.term));
    if (entry.reading) head.append(el("span", "dictionary-entry__reading", entry.reading));
    article.append(head);

    const source = t("dictionary.entrySource", {
      title: entry.dictionaryTitle || t("dictionary.defaultTitle"),
      format: getFormatLabel(entry.dictionaryFormat),
    });
    article.append(el("p", "dictionary-entry__source", source));

    const definitions = el("div", "dictionary-entry__definitions");
    for (const definition of entry.definitions || []) {
      definitions.append(el("p", "dictionary-entry__definition", definition));
    }
    article.append(definitions);

    const meta = el("div", "dictionary-entry__meta");
    if (entry.frequency) {
      meta.append(
        el(
          "span",
          "dictionary-entry__meta-item",
          t("dictionary.frequency", { value: entry.frequency }),
        ),
      );
    }
    if (entry.pitch) {
      meta.append(
        el("span", "dictionary-entry__meta-item", t("dictionary.accent", { value: entry.pitch })),
      );
    }
    if (entry.ipa) {
      meta.append(
        el("span", "dictionary-entry__meta-item", t("dictionary.ipa", { value: entry.ipa })),
      );
    }
    const tags = Array.from(
      new Set([...(entry.definitionTags || []), ...(entry.tags || [])].filter(Boolean)),
    );
    if (tags.length) {
      const tagList = el("div", "dictionary-entry__tags");
      for (const tag of tags) {
        const chip = el("span", "dictionary-entry__tag", tag);
        const title = tagTitle(tag, entry.tagMeta || tagMeta);
        if (title) chip.title = title;
        tagList.append(chip);
      }
      meta.append(tagList);
    }
    if (meta.childElementCount > 0) article.append(meta);
    return article;
  }

  function renderKanji(kanjiList, tagMeta) {
    const section = el("section", "dictionary-kanji");
    section.append(el("h3", "dictionary-kanji__title", "Kanji"));
    const list = el("div", "dictionary-kanji__list");

    for (const kanji of kanjiList) {
      const item = el("article", "dictionary-kanji__item");
      const head = el("div", "dictionary-kanji__head");
      head.append(el("span", "dictionary-kanji__char", kanji.character));
      const readings = [];
      if (kanji.onyomi?.length)
        readings.push(t("dictionary.on", { value: kanji.onyomi.join("、") }));
      if (kanji.kunyomi?.length)
        readings.push(t("dictionary.kun", { value: kanji.kunyomi.join("、") }));
      if (readings.length) {
        head.append(el("span", "dictionary-kanji__readings", readings.join(" · ")));
      }
      item.append(head);
      if (kanji.meanings?.length) {
        item.append(el("p", "dictionary-kanji__meanings", kanji.meanings.join("; ")));
      }
      const metaBits = [];
      if (kanji.frequency) metaBits.push(t("dictionary.frequency", { value: kanji.frequency }));
      if (kanji.tags?.length) metaBits.push(kanji.tags.join(" · "));
      metaBits.push(kanji.dictionaryTitle || t("dictionary.defaultTitle"));
      item.append(el("p", "dictionary-kanji__meta", metaBits.filter(Boolean).join(" · ")));
      if (kanji.tags?.length) {
        const tagList = el("div", "dictionary-entry__tags");
        for (const tag of kanji.tags) {
          const chip = el("span", "dictionary-entry__tag", tag);
          const title = tagTitle(tag, kanji.tagMeta || tagMeta);
          if (title) chip.title = title;
          tagList.append(chip);
        }
        item.append(tagList);
      }
      list.append(item);
    }

    section.append(list);
    return section;
  }

  function renderLookupResult(result) {
    renderListenUi();
    const container = elements.results;
    if (!container) return;
    container.replaceChildren();
    if (!result) {
      renderIdle();
      return;
    }

    const hasEntries = (result.results?.length || 0) > 0;
    const hasKanji = (result.kanji?.length || 0) > 0;

    if (!hasEntries && !hasKanji) {
      if (!result.dictionaryCount) {
        container.append(
          emptyState(
            t("dictionary.noActive"),
            t("dictionary.noActiveText"),
            t("dictionary.formatsHint"),
          ),
        );
      } else {
        container.append(
          emptyState(
            t("dictionary.noResults", { query: result.query }),
            t("dictionary.noResultsHint"),
            tCount("dictionary.searchedCount", result.dictionaryCount),
          ),
        );
      }
      refreshIcons();
      return;
    }

    container.append(el("p", "dictionary-results__summary", formatMatchSummary(result)));

    if (hasEntries) {
      const list = el("div", "dictionary-results__list");
      for (const entry of result.results) {
        list.append(renderEntry(entry));
      }
      container.append(list);
    }

    if (hasKanji) {
      container.append(renderKanji(result.kanji, result.tagMeta));
    }
    refreshIcons();
  }

  return {
    emptyState,
    renderIdle,
    renderLoading,
    formatMatchSummary,
    renderEntry,
    renderKanji,
    renderLookupResult,
  };
}
