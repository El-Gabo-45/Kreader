import { t, onLocaleChanged } from "../../shared/i18n/index.js";
import {
  applyFontStyle,
  loadAppSettings,
  updateAppSettings,
} from "../../shared/storage/appSettings.js";
import {
  deleteUserFont,
  getRegisteredUserFont,
  getUserFontId,
  getUserFontStyle,
  loadUserFonts,
  registerUserFont,
  saveUserFont,
  unregisterUserFont,
  validateUserFontFile,
} from "../../shared/storage/userFontStore.js";

const FONT_EXTENSION_RE = /\.(woff2?|ttf|otf)$/i;

function createId() {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  const values = new Uint8Array(16);
  crypto.getRandomValues(values);
  values[6] = (values[6] & 0x0f) | 0x40;
  values[8] = (values[8] & 0x3f) | 0x80;
  return [...values]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

function cleanFontName(fileName) {
  return (
    String(fileName ?? "")
      .replace(FONT_EXTENSION_RE, "")
      .replace(/\p{Cc}/gu, "")
      .trim()
      .slice(0, 80) || "Font"
  );
}

export async function initUserFontSettings({ root = document } = {}) {
  const fontSelect = root.querySelector("#settings-font-style");
  const fileInput = root.querySelector("#settings-font-file");
  const uploadButton = root.querySelector("#settings-font-upload");
  const fontList = root.querySelector("#settings-custom-font-list");
  const status = root.querySelector("#settings-custom-font-status");

  if (!fontSelect || !fileInput || !uploadButton || !fontList || !status) {
    return { destroy() {} };
  }

  let records = [];
  let destroyed = false;

  function setStatus(message, values = {}) {
    status.textContent = t(message, values);
  }

  function renderOptions() {
    fontSelect.querySelectorAll("option[data-user-font-id]").forEach((option) => option.remove());
    for (const record of records) {
      if (!getRegisteredUserFont(record.id)) continue;
      const option = document.createElement("option");
      option.value = getUserFontStyle(record.id);
      option.dataset.userFontId = record.id;
      option.textContent = t("settings.fontCustom", { name: record.name });
      fontSelect.append(option);
    }
    const selectedStyle = loadAppSettings().fontStyle;
    fontSelect.value = selectedStyle;
  }

  function renderList() {
    fontList.replaceChildren();
    if (records.length === 0) {
      fontList.append(document.createTextNode(t("settings.fontEmpty")));
      return;
    }

    for (const record of records) {
      const row = document.createElement("div");
      row.className = "settings-actions";
      const name = document.createElement("span");
      name.textContent = record.name;
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "settings-button settings-button--small";
      removeButton.textContent = t("settings.fontRemove");
      removeButton.setAttribute("aria-label", t("settings.fontRemoveNamed", { name: record.name }));
      removeButton.addEventListener("click", () => void removeFont(record));
      row.append(name, removeButton);
      fontList.append(row);
    }
  }

  async function removeFont(record) {
    const style = getUserFontStyle(record.id);
    if (fontSelect.value === style) {
      fontSelect.value = "system";
      fontSelect.dispatchEvent(new Event("change", { bubbles: true }));
      applyFontStyle("system");
    }
    try {
      await deleteUserFont(record.id);
      unregisterUserFont(record.id);
      records = records.filter((item) => item.id !== record.id);
      renderOptions();
      renderList();
      setStatus("settings.fontRemoved", { name: record.name });
    } catch {
      setStatus("settings.fontRemoveError");
    }
  }

  async function onFileChange() {
    const file = fileInput.files?.[0];
    if (!file) return;
    uploadButton.disabled = true;
    setStatus("settings.fontLoading", { name: file.name });

    const id = createId();
    const record = {
      id,
      name: cleanFontName(file.name),
      format: file.name
        .toLowerCase()
        .match(FONT_EXTENSION_RE)?.[0]
        .slice(1)
        .replace("ttf", "truetype")
        .replace("otf", "opentype"),
      blob: file.slice(0, file.size, file.type),
      addedAt: Date.now(),
    };

    try {
      await validateUserFontFile(file);
      await saveUserFont(record);
      try {
        await registerUserFont(record);
      } catch (error) {
        await deleteUserFont(record.id);
        throw error;
      }
      records = [...records.filter((item) => item.id !== record.id), record];
      renderOptions();
      renderList();
      fontSelect.value = getUserFontStyle(record.id);
      fontSelect.dispatchEvent(new Event("change", { bubbles: true }));
      setStatus("settings.fontAdded", { name: record.name });
    } catch (error) {
      const key =
        error?.message === "unsupported-format"
          ? "settings.fontFormatError"
          : "settings.fontInvalidError";
      setStatus(key);
    } finally {
      fileInput.value = "";
      uploadButton.disabled = false;
    }
  }

  function onUploadClick() {
    fileInput.click();
  }

  uploadButton.addEventListener("click", onUploadClick);
  fileInput.addEventListener("change", onFileChange);
  const unsubscribeLocale = onLocaleChanged(() => {
    if (destroyed) return;
    renderOptions();
    renderList();
  });

  try {
    const savedRecords = await loadUserFonts();
    for (const record of savedRecords) {
      try {
        await registerUserFont(record);
        records.push(record);
      } catch {
        // Ignore corrupt or unsupported stored fonts without blocking startup.
      }
    }
  } catch {
    uploadButton.disabled = true;
    setStatus("settings.fontStorageError");
  }

  const selectedStyle = loadAppSettings().fontStyle;
  const selectedId = getUserFontId(selectedStyle);
  if (selectedId && !getRegisteredUserFont(selectedId)) {
    updateAppSettings({ fontStyle: "system" }, { source: "local" });
  }
  renderOptions();
  renderList();
  applyFontStyle(loadAppSettings().fontStyle);

  return {
    destroy() {
      destroyed = true;
      unsubscribeLocale?.();
      uploadButton.removeEventListener("click", onUploadClick);
      fileInput.removeEventListener("change", onFileChange);
    },
  };
}
