/**
 * Mensajes de progreso, errores y resumen de operaciones de la biblioteca.
 */

import { t, tCount } from "../../shared/i18n/index.js";

export function createLibraryFeedbackMessages({ setStatus, setBanner, openSourcesPanel }) {
  function handleError(error, fallbackMessage = t("library.operationFailed")) {
    console.error(fallbackMessage, error);
    setStatus("", false);
    const message = error?.message ? `${fallbackMessage} ${error.message}` : fallbackMessage;
    setBanner("error", message);
  }

  function summarizeChanges(totals) {
    const parts = [];
    if (totals.added) parts.push(tCount("library.newBook", totals.added));
    if (totals.updated) parts.push(tCount("library.summaryUpdated", totals.updated));
    if (totals.removed) parts.push(tCount("library.summaryRemoved", totals.removed));
    return parts.join(" · ");
  }

  function handleProgress(progress) {
    if (!progress) return;
    if (progress.phase === "discover") {
      const count = Number(progress.count) || 0;
      const sourceName = progress.sourceName || t("library.folderDefault");
      setStatus(
        count
          ? t("library.searchingFound", {
              name: sourceName,
              found: tCount("library.found", count),
            })
          : t("library.searchingNamed", { name: sourceName }),
        true,
      );
    } else if (progress.phase === "inspect") {
      const current = Number(progress.current) || 0;
      const total = Number(progress.total) || 0;
      const step = total ? `${current}/${total}` : `${current}`;
      setStatus(
        t("library.preparingCount", {
          step,
          relative: progress.relativePath ? `: «${progress.relativePath}»` : "…",
        }),
        true,
      );
    }
  }

  function showScanSummary(totals, { prefix = "", ignored = 0, anySource = true } = {}) {
    if (totals.needsPermission) {
      setBanner("warning", t("library.reconnectSome"), {
        label: t("library.viewSources"),
        handler: openSourcesPanel,
      });
      return;
    }
    const changed = summarizeChanges(totals);
    if (changed) {
      setBanner("success", `${prefix ? `${prefix}: ` : ""}${changed}.`);
      return;
    }
    if (!anySource || !totals.skipped) {
      setBanner(
        "warning",
        ignored > 0 ? t("library.compatibleNotFound") : t("library.compatibleNotFoundShort"),
      );
      return;
    }
    if (ignored > 0) {
      setBanner(
        "info",
        t("library.noSupportedChanges", { ignored: tCount("library.ignoredFiles", ignored) }),
      );
    } else {
      setBanner("info", t("library.alreadyInLibrary"));
    }
  }

  return {
    handleError,
    summarizeChanges,
    handleProgress,
    showScanSummary,
  };
}
