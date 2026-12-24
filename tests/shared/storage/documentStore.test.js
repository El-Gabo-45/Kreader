import { describe, it, expect, vi } from "vite-plus/test";
import {
  clearLastDocument,
  clearLastView,
  loadLastDocument,
  loadLastView,
  saveLastDocument,
  saveLastView,
} from "../../../shared/storage/documentStore.js";

function makeRequest(executor) {
  const request = {};
  queueMicrotask(() => {
    try {
      request.result = executor();
      request.onsuccess?.();
    } catch (error) {
      request.error = error;
      request.onerror?.();
    }
  });
  return request;
}

function createFakeIndexedDB() {
  const records = new Map();
  const objectStore = {
    put(value, key) {
      records.set(key, value);
      return makeRequest(() => key);
    },
    get(key) {
      return makeRequest(() => records.get(key));
    },
    delete(key) {
      records.delete(key);
      return makeRequest(() => undefined);
    },
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => objectStore }),
  };
  return {
    open: vi.fn(() => {
      const request = {};
      queueMicrotask(() => {
        request.result = db;
        request.onsuccess?.();
      });
      return request;
    }),
  };
}

describe("documentStore", () => {
  it("no falla cuando IndexedDB no está disponible", async () => {
    expect(await loadLastDocument()).toBeNull();
    const saved = await saveLastDocument({
      file: new File(["x"], "doc.pdf", { type: "application/pdf" }),
      docType: "pdf",
    });
    expect(typeof saved).toBe("boolean");
    expect(await clearLastDocument()).toBe(false);
  });
});

describe("documentStore: última vista", () => {
  it("guarda, consulta, valida y limpia la última vista", async () => {
    const fakeIndexedDB = createFakeIndexedDB();
    vi.stubGlobal("indexedDB", fakeIndexedDB);
    try {
      expect(await loadLastView()).toBeNull();
      expect(await saveLastView("otra")).toBe(false);
      expect(await loadLastView()).toBeNull();

      expect(await saveLastView("LIBRARY")).toBe(true);
      expect(await loadLastView()).toBe("library");

      expect(await saveLastView("document")).toBe(true);
      expect(await loadLastView()).toBe("document");

      expect(await clearLastView()).toBe(true);
      expect(await loadLastView()).toBeNull();
      expect(fakeIndexedDB.open).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
