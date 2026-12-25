import { t } from "../../shared/i18n/index.js";
import { formatBytes } from "./ttsModel.js";

export function systemVoiceValue(voice) {
  return String(voice?.voiceURI || voice?.name || "");
}

export function formatQualityLabel(quality) {
  switch (quality) {
    case "Rápida (x_low)":
      return t("tts.qualityFastXLow");
    case "Rápida (low)":
      return t("tts.qualityFastLow");
    default:
      return quality === "Media" ? t("tts.qualityMedium") : String(quality || "");
  }
}

export function formatLanguageLabel(voice) {
  const code = voice?.language || voice?.code || "";
  if (code === "es-ES") return t("tts.languageEsES");
  if (code === "es-MX") return t("tts.languageEsMX");
  return voice?.languageLabel || voice?.label || code || "";
}

export function formatLicenseName(license) {
  const name = String(license?.name || "");
  return name === "Dominio público" ? t("tts.licensePublicDomain") : name;
}

export function formatVoiceName(voice) {
  const name = String(voice?.name || t("tts.voiceName"));
  switch (name) {
    case "CarlFM (rápida)":
      return t("tts.voiceNameCarlfmFast");
    case "LibriTTS-R (904 voces)":
      return t("tts.voiceNameLibrittsVoices", { count: 904 });
    case "Google (multi-voz)":
      return t("tts.voiceNameGoogleMulti");
    case "MLS (multi-voz)":
      return t("tts.voiceNameMlsMulti");
    default:
      return name;
  }
}

export function formatCacheProgress(voice, progress) {
  if (progress?.fromCache) return t("tts.loadingVoiceCache", { name: formatVoiceName(voice) });
  const kind = progress?.asset === "tokens" ? "tokens" : t("tts.modelAsset");
  if (progress?.percent != null) {
    return t("tts.downloadingVoiceProgress", {
      name: formatVoiceName(voice),
      kind,
      percent: progress.percent,
    });
  }
  if (progress?.loaded) {
    return t("tts.downloadingVoiceSize", {
      name: formatVoiceName(voice),
      size: formatBytes(progress.loaded),
    });
  }
  return t("tts.downloadingVoiceSimple", { name: formatVoiceName(voice) });
}

