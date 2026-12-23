import { describe, it, expect, vi } from "vite-plus/test";
import {
  APP_SETTINGS_KEY,
  loadAppSettings,
  saveAppSettings,
} from "../../../shared/storage/appSettings.js";
import { createLocalSettingsSync } from "../../../shared/storage/localSettingsSync.js";

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function createChannelBus() {
  const channels = new Set();
  return {
    factory(name) {
      const channel = {
        name,
        onmessage: null,
        postMessage(message) {
          for (const other of channels) {
            if (other !== channel && other.name === name) {
              other.onmessage?.({ data: message });
            }
          }
        },
        close: vi.fn(() => channels.delete(channel)),
      };
      channels.add(channel);
      return channel;
    },
    channels,
  };
}

describe("localSettingsSync", () => {
  it("sincroniza ajustes entre dos instancias mediante BroadcastChannel local", () => {
    const storage = createMemoryStorage();
    const bus = createChannelBus();
    const windowTarget = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const receivedA = vi.fn();
    const receivedB = vi.fn();
    const syncA = createLocalSettingsSync({
      storage,
      windowTarget,
      channelFactory: bus.factory,
      onRemoteSettings: receivedA,
      now: () => 10,
    });
    const syncB = createLocalSettingsSync({
      storage,
      windowTarget,
      channelFactory: bus.factory,
      onRemoteSettings: receivedB,
      now: () => 20,
    });

    const next = {
      ...loadAppSettings(storage),
      theme: "dark",
      accentColor: "#c94a3f",
      pdfScale: 2,
    };
    saveAppSettings(next, storage);
    syncA.broadcast(next);

    expect(receivedB).toHaveBeenCalledTimes(1);
    expect(receivedB.mock.calls[0][0]).toMatchObject({
      theme: "dark",
      accentColor: "#c94a3f",
      pdfScale: 2,
    });
    expect(receivedB.mock.calls[0][1]).toMatchObject({ source: "broadcast" });
    expect(receivedA).not.toHaveBeenCalled();

    syncA.destroy();
    syncB.destroy();
    expect(bus.channels.size).toBe(0);
  });

  it("ignora cambios entrantes cuando la sincronización está desactivada", () => {
    const storage = createMemoryStorage({
      [APP_SETTINGS_KEY]: JSON.stringify({ ...loadAppSettings(), syncEnabled: false }),
    });
    const sync = createLocalSettingsSync({
      storage,
      channelFactory: null,
      windowTarget: null,
    });
    const applied = sync.receive({ ...loadAppSettings(storage), theme: "dark", syncEnabled: true });
    expect(applied).toBe(false);
    expect(loadAppSettings(storage).theme).toBe("system");
    expect(sync.hasChannel).toBe(false);
    sync.destroy();
  });

  it("usa el evento storage como respaldo y permite sincronizar manualmente", () => {
    const storage = createMemoryStorage();
    const listeners = {};
    const windowTarget = {
      addEventListener: vi.fn((type, handler) => {
        listeners[type] = handler;
      }),
      removeEventListener: vi.fn((type) => {
        delete listeners[type];
      }),
    };
    const onRemoteSettings = vi.fn();
    const onStatus = vi.fn();
    const sync = createLocalSettingsSync({
      storage,
      windowTarget,
      channelFactory: null,
      onRemoteSettings,
      onStatus,
      now: () => 55,
    });

    const remoteSettings = { ...loadAppSettings(storage), epubFontSize: 180, theme: "light" };
    listeners.storage?.({
      key: APP_SETTINGS_KEY,
      newValue: JSON.stringify(remoteSettings),
    });
    expect(onRemoteSettings).toHaveBeenCalledTimes(1);
    expect(onRemoteSettings.mock.calls[0][0].epubFontSize).toBe(180);
    expect(loadAppSettings(storage).epubFontSize).toBe(180);

    const manual = sync.syncNow();
    expect(manual.epubFontSize).toBe(180);
    expect(onStatus).toHaveBeenLastCalledWith({ ok: true, source: "manual", at: 55 });
    expect(onRemoteSettings).toHaveBeenCalledTimes(2);

    // Eventos de otras claves o sin newValue no deben hacer nada.
    listeners.storage?.({ key: "otra", newValue: "{}" });
    listeners.storage?.({ key: APP_SETTINGS_KEY, newValue: null });
    expect(onRemoteSettings).toHaveBeenCalledTimes(2);

    sync.destroy();
    expect(windowTarget.removeEventListener).toHaveBeenCalledWith("storage", expect.any(Function));
  });
});
