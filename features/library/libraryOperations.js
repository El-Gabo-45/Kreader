/**
 * Operaciones de archivos y fuentes de la biblioteca: importar libros o
 * carpetas, procesar arrastrar y soltar, escanear fuentes y actualizar.
 */

import { t } from "../../shared/i18n/index.js";
import { getFileListRootName } from "./librarySources.js";
import { isAbortError } from "./libraryUiHelpers.js";

export function createLibraryOperations({
  service,
  view,
  elements,
  getState,
  updateBusy,
  setStatus,
  setBanner,
  dismissBanner,
  getBannerState,
  handleProgress,
  handleError,
  showScanSummary,
  summarizeChanges,
  reloadState,
}) {
  async function importFileList(
    fileList,
    { rootName = "", sourceName = "", createSource = true } = {},
  ) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationFiles"));
      return null;
    }
    view.scanning = true;
    updateBusy();
    setStatus(t("library.preparingSelected"), true);
    try {
      const result = await service.importFiles(fileList, {
        rootName,
        sourceName: sourceName || t("library.localFiles"),
        createSource,
        onProgress: handleProgress,
      });
      await reloadState();
      if (!result?.source) {
        showScanSummary(
          { added: 0, updated: 0, removed: 0, skipped: 0 },
          { ignored: result?.ignored || 0 },
        );
        return result;
      }
      showScanSummary(
        {
          added: result.added || 0,
          updated: result.updated || 0,
          removed: result.removed || 0,
          skipped: result.skipped || 0,
        },
        { ignored: result.ignored || 0 },
      );
      return result;
    } catch (error) {
      handleError(error, t("library.addBooksFailed"));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function addDirectoryHandle(handle) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationFolder"));
      return null;
    }
    view.scanning = true;
    updateBusy();
    setStatus(
      t("library.analyzingNamed", { name: handle.name || t("library.folderDefault") }),
      true,
    );
    try {
      const result = await service.addDirectoryHandle(handle, {
        interactivePermission: true,
        onProgress: handleProgress,
      });
      await reloadState();
      showScanSummary(
        {
          added: result.added || 0,
          updated: result.updated || 0,
          removed: result.removed || 0,
          skipped: result.skipped || 0,
          needsPermission: result.needsPermission,
        },
        { anySource: result.added + result.updated + result.skipped > 0 },
      );
      return result;
    } catch (error) {
      handleError(error, t("library.addFolderFailed"));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function chooseFolder() {
    const picker =
      typeof window.showDirectoryPicker === "function"
        ? () => window.showDirectoryPicker({ id: "kreader-library", mode: "read" })
        : null;
    if (!picker) {
      elements.folderInput?.click();
      return;
    }
    let handle = null;
    try {
      handle = await picker();
    } catch (error) {
      if (isAbortError(error)) return;
      setBanner("error", t("library.folderPickerFailed"));
      return;
    }
    if (!handle) return;
    await addDirectoryHandle(handle);
  }

  async function handleFolderInput(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const rootName = getFileListRootName(files);
    await importFileList(files, { createSource: true, rootName });
    event.target.value = "";
  }

  async function handleFilesInput(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    await importFileList(files, {
      createSource: true,
      rootName: t("library.localFiles"),
      sourceName: t("library.localFiles"),
    });
    event.target.value = "";
  }

  function mergeTotals(target, result) {
    if (!result) return target;
    target.added += result.added || 0;
    target.updated += result.updated || 0;
    target.removed += result.removed || 0;
    target.skipped += result.skipped || 0;
    if (result.needsPermission) target.needsPermission = true;
    return target;
  }

  async function processDroppedItems(captured) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationDrop"));
      return;
    }
    view.scanning = true;
    updateBusy();
    const totals = { added: 0, updated: 0, removed: 0, skipped: 0, needsPermission: false };
    let ignored = 0;
    let anySource = false;
    try {
      const handles = (await Promise.all(captured.handlePromises || [])).filter(Boolean);
      const directories = handles.filter((handle) => handle.kind === "directory");
      const fileHandles = handles.filter((handle) => handle.kind === "file");

      for (const directory of directories) {
        setStatus(
          t("library.analyzingNamed", { name: directory.name || t("library.folderDefault") }),
          true,
        );
        try {
          const result = await service.addDirectoryHandle(directory, {
            interactivePermission: true,
            onProgress: handleProgress,
          });
          mergeTotals(totals, result);
          anySource = true;
        } catch (error) {
          console.warn(t("library.dropFolderFailed"), error);
        }
      }

      const droppedFiles = [];
      for (const handle of fileHandles) {
        try {
          droppedFiles.push(await handle.getFile());
        } catch (error) {
          console.warn(t("library.dropFileReadFailed"), error);
          ignored += 1;
        }
      }
      if (!directories.length && !fileHandles.length) {
        droppedFiles.push(...(captured.files || []));
      }

      if (droppedFiles.length) {
        const webkitRoot = getFileListRootName(droppedFiles);
        setStatus(t("library.preparingDropped"), true);
        const result = await service.importFiles(droppedFiles, {
          createSource: true,
          rootName: webkitRoot || t("library.localFiles"),
          sourceName: t("library.localFiles"),
          onProgress: handleProgress,
        });
        mergeTotals(totals, result);
        ignored += result.ignored || 0;
        if (result.source) anySource = true;
      }

      await reloadState();
      showScanSummary(totals, { ignored, anySource });
    } catch (error) {
      handleError(error, t("library.dropItemsFailed"));
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function scanSingleSource(source, { interactivePermission = false, notify = false } = {}) {
    if (view.scanning) return null;
    view.scanning = true;
    updateBusy();
    setStatus(t("library.updatingNamed", { name: source.name }), true);
    try {
      const result = await service.scanSource(source, {
        interactivePermission,
        onProgress: handleProgress,
      });
      await reloadState();
      if (result.needsPermission) {
        setBanner("warning", t("library.sourcePermission", { name: source.name }), {
          label: t("library.reconnect"),
          handler: () => void reconnectSource(result.source || source),
        });
      } else if (notify) {
        showScanSummary(
          {
            added: result.added || 0,
            updated: result.updated || 0,
            removed: result.removed || 0,
            skipped: result.skipped || 0,
          },
          {},
        );
      }
      return result;
    } catch (error) {
      handleError(error, t("library.updateFailedNamed", { name: source.name }));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function reconnectSource(source) {
    await scanSingleSource(source, { interactivePermission: true, notify: true });
  }

  async function refresh({ manual = false } = {}) {
    if (view.scanning) return null;
    if (!getState().sources.length) {
      if (manual) {
        setBanner("info", t("library.addSourceToUpdate"));
      }
      return null;
    }
    view.scanning = true;
    updateBusy();
    const totals = { added: 0, updated: 0, removed: 0, skipped: 0 };
    const permissionSources = [];
    const failed = [];
    try {
      for (const source of getState().sources) {
        setStatus(t("library.updatingNamed", { name: source.name }), true);
        try {
          const result = await service.scanSource(source, {
            interactivePermission: false,
            onProgress: handleProgress,
          });
          mergeTotals(totals, result);
          if (result.needsPermission)
            permissionSources.push(source.name || t("library.folderDefault"));
        } catch (error) {
          console.warn(t("library.updateFailedSourceNamed", { name: source.name }), error);
          failed.push(source.name || t("library.folderDefault"));
        }
      }
      await reloadState();
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }

    const changed = summarizeChanges(totals);
    if (permissionSources.length) {
      setBanner(
        "warning",
        t("library.permissionReconnectMany", {
          names: permissionSources.map((name) => t("library.quotedName", { name })).join(", "),
        }),
        { label: t("library.viewSources"), handler: openSourcesPanel },
      );
    } else if (failed.length) {
      setBanner(
        "error",
        t("library.updateSomeFailed", {
          names: failed.map((name) => t("library.quotedName", { name })).join(", "),
        }),
      );
    } else if (changed) {
      setBanner("success", t("library.updatedWithChanges", { changes: changed }));
    } else if (manual) {
      setBanner("info", t("library.updatedNoChanges"));
    } else if (getBannerState()?.type === "success") {
      dismissBanner();
    }
    return { ...totals, permissionSources, failed };
  }

  return {
    importFileList,
    addDirectoryHandle,
    chooseFolder,
    handleFolderInput,
    handleFilesInput,
    processDroppedItems,
    scanSingleSource,
    reconnectSource,
    refresh,
  };
}
