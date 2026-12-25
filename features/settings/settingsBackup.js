/**
 * Copias de seguridad locales del panel de ajustes: exportar, importar y
 * mostrar el estado de la última operación.
 */

import {
  downloadTextFile,
  exportBackup,
  importBackup,
  makeBackupFileName,
  readFileText,
  serializeBackup,
} from "../../shared/storage/backupManager.js";
import { loadAppSettings } from "../../shared/storage/appSettings.js";
import { t, tCount } from "../../shared/i18n/index.js";

export function formatScale(scale) {
  return `${Number(scale).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}×`;
}

export function createSettingsBackup({
  elements,
  state,
  storage,
  now,
  dispatchSettingsChanged,
  exportBackupFn = exportBackup,
  importBackupFn = importBackup,
  downloadBackupFn = downloadTextFile,
  readBackupFileFn = readFileText,
}) {
  function renderBackupStatus() {
    const node = elements.backupStatus;
    if (!node) return;
    const status = state.backupStatus;
    if (!status) {
      node.hidden = true;
      node.textContent = "";
      node.dataset.type = "";
      return;
    }
    node.hidden = false;
    node.textContent =
      status.key === undefined
        ? status.raw
        : status.count === undefined
          ? t(status.key, status.params)
          : tCount(status.key, status.count, status.params);
    node.dataset.type = status.type || "info";
  }

  function setBackupStatus(type, text, { key = undefined, count = undefined, params = {} } = {}) {
    state.backupStatus = { type, raw: text ?? "", key, count, params };
    renderBackupStatus();
  }

  function onBackupExport() {
    try {
      const snapshot = exportBackupFn({ storage, now: () => now() });
      const fileName = makeBackupFileName(now());
      downloadBackupFn(serializeBackup(snapshot), fileName);
      const count = Object.keys(snapshot?.entries || {}).length;
      setBackupStatus("success", "", { key: "settings.backupExported", count });
    } catch (error) {
      setBackupStatus("error", error?.message || t("settings.backupExportFailed"));
    }
  }

  async function onBackupFileSelected() {
    const file = elements.backupFileInput?.files?.[0];
    if (!file) return;
    try {
      const text = await readBackupFileFn(file);
      const result = importBackupFn(text, { storage, merge: true });
      const settings = loadAppSettings(storage);
      const key = result.skipped ? "settings.backupRestoredSkipped" : "settings.backupRestored";
      setBackupStatus("success", "", {
        key,
        count: result.restored,
        params: { skipped: result.skipped || 0 },
      });
      dispatchSettingsChanged(settings, { source: "import", patch: { ...settings } });
    } catch (error) {
      setBackupStatus("error", error?.message || t("settings.backupImportFailed"));
    } finally {
      if (elements.backupFileInput) elements.backupFileInput.value = "";
    }
  }

  function onBackupImportClick() {
    elements.backupFileInput?.click();
  }

  function onBackupFileChange() {
    void onBackupFileSelected();
  }

  return {
    renderBackupStatus,
    onBackupExport,
    onBackupFileSelected,
    onBackupImportClick,
    onBackupFileChange,
  };
}
