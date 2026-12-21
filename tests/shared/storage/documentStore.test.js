import { describe, it, expect } from "vite-plus/test";
import {
  clearLastDocument,
  loadLastDocument,
  saveLastDocument,
} from "../../../shared/storage/documentStore.js";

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
