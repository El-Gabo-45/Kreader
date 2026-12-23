/**
 * Sincronización local de ajustes entre pestañas del mismo navegador.
 * Usa BroadcastChannel cuando está disponible y el evento `storage` como
 * respaldo. No requiere servidor ni conexión externa.
 */

import {
  APP_SETTINGS_KEY,
  loadAppSettings,
  normalizeAppSettings,
  saveAppSettings,
} from "./appSettings.js";

export const SETTINGS_SYNC_CHANNEL = "kreader-settings-sync";
export const SETTINGS_SYNC_MESSAGE = "kreader:settings";

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function signature(settings) {
  return JSON.stringify(normalizeAppSettings(settings));
}

export function createLocalSettingsSync({
  storage = getDefaultStorage(),
  windowTarget = typeof window !== "undefined" ? window : null,
  channelFactory = typeof BroadcastChannel !== "undefined"
    ? (name) => new BroadcastChannel(name)
    : null,
  channelName = SETTINGS_SYNC_CHANNEL,
  onRemoteSettings = null,
  onStatus = null,
  now = () => Date.now(),
} = {}) {
  let channel = null;
  try {
    channel = typeof channelFactory === "function" ? channelFactory(channelName) : null;
  } catch {
    channel = null;
  }

  let destroyed = false;
  let lastSignature = signature(loadAppSettings(storage));
  let lastEnabled = loadAppSettings(storage).syncEnabled !== false;

  function emitStatus(status) {
    try {
      onStatus?.(status);
    } catch {
      // La UI de estado no debe romper la sincronización.
    }
  }

  function handleIncoming(rawSettings, source, at) {
    if (destroyed) return false;
    const current = loadAppSettings(storage);
    const currentlyEnabled = current.syncEnabled !== false;
    // Si la sincronización automática ya estaba desactivada, ignoramos cambios entrantes.
    // Permitimos la transición true -> false para que otras pestañas reflejen el apagado.
    if (!currentlyEnabled && !lastEnabled) return false;

    const settings = normalizeAppSettings(rawSettings);
    const nextSignature = signature(settings);
    if (nextSignature === lastSignature) {
      lastEnabled = settings.syncEnabled !== false;
      return false;
    }

    lastSignature = nextSignature;
    lastEnabled = settings.syncEnabled !== false;
    if (signature(loadAppSettings(storage)) !== nextSignature) {
      saveAppSettings(settings, storage);
    }

    const timestamp = Number.isFinite(Number(at)) && Number(at) > 0 ? Number(at) : now();
    try {
      onRemoteSettings?.(settings, { source, at: timestamp });
    } catch (error) {
      console.warn("No se pudieron aplicar los ajustes sincronizados:", error);
    }
    emitStatus({ ok: true, source, at: timestamp });
    return true;
  }

  function broadcast(settings = loadAppSettings(storage)) {
    if (destroyed) return normalizeAppSettings(settings);
    const normalized = normalizeAppSettings(settings);
    const sig = signature(normalized);
    lastSignature = sig;
    lastEnabled = normalized.syncEnabled !== false;
    const at = now();
    try {
      channel?.postMessage?.({
        type: SETTINGS_SYNC_MESSAGE,
        settings: normalized,
        at,
      });
    } catch {
      // Sin canal disponible seguimos funcionando con el evento storage.
    }
    return normalized;
  }

  function onChannelMessage(event) {
    const data = event?.data;
    if (!data || data.type !== SETTINGS_SYNC_MESSAGE || !data.settings) return;
    handleIncoming(data.settings, "broadcast", data.at);
  }

  function onStorage(event) {
    if (!event || event.key !== APP_SETTINGS_KEY || !event.newValue) return;
    let parsed = null;
    try {
      parsed = JSON.parse(event.newValue);
    } catch {
      return;
    }
    handleIncoming(parsed, "storage", now());
  }

  if (channel) {
    try {
      channel.onmessage = onChannelMessage;
    } catch {
      channel = null;
    }
  }
  try {
    windowTarget?.addEventListener?.("storage", onStorage);
  } catch {
    // Algunos entornos no permiten listeners de storage.
  }

  function syncNow() {
    if (destroyed) return loadAppSettings(storage);
    const settings = loadAppSettings(storage);
    lastSignature = signature(settings);
    lastEnabled = settings.syncEnabled !== false;
    const at = now();
    try {
      onRemoteSettings?.(settings, { source: "manual", at });
    } catch (error) {
      console.warn("No se pudieron aplicar los ajustes al sincronizar:", error);
    }
    try {
      channel?.postMessage?.({
        type: SETTINGS_SYNC_MESSAGE,
        settings,
        at,
      });
    } catch {
      // ignorar
    }
    emitStatus({ ok: true, source: "manual", at });
    return settings;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (channel) {
      try {
        channel.onmessage = null;
      } catch {
        // ignorar
      }
      try {
        channel.close?.();
      } catch {
        // ignorar
      }
    }
    channel = null;
    try {
      windowTarget?.removeEventListener?.("storage", onStorage);
    } catch {
      // ignorar
    }
  }

  return {
    broadcast,
    syncNow,
    destroy,
    hasChannel: Boolean(channel),
    receive: (settings, source = "broadcast") => handleIncoming(settings, source, now()),
  };
}
