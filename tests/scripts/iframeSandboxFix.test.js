import { describe, expect, it } from "vite-plus/test";
import {
  installIframeSandboxFix,
  restrictFoliateSandbox,
} from "../../shared/dom/iframeSandboxFix.js";

describe("iframeSandboxFix", () => {
  it("retira allow-scripts de la combinación insegura de foliate", () => {
    expect(restrictFoliateSandbox("allow-same-origin allow-scripts")).toBe("allow-same-origin");
    expect(restrictFoliateSandbox("allow-scripts allow-same-origin")).toBe("allow-same-origin");
    expect(restrictFoliateSandbox("allow-scripts allow-same-origin allow-forms")).toBe(
      "allow-same-origin",
    );
  });

  it("no modifica otras políticas sandbox", () => {
    expect(restrictFoliateSandbox("allow-same-origin")).toBe("allow-same-origin");
    expect(restrictFoliateSandbox("allow-scripts")).toBe("allow-scripts");
    expect(restrictFoliateSandbox("allow-scripts allow-forms")).toBe("allow-scripts allow-forms");
    expect(restrictFoliateSandbox("")).toBe("");
  });

  it("aplica la política restrictiva al iframe de foliate y es idempotente", () => {
    expect(installIframeSandboxFix()).toBe(true);
    expect(installIframeSandboxFix()).toBe(true);

    const foliateFrame = document.createElement("iframe");
    foliateFrame.setAttribute("sandbox", "allow-same-origin allow-scripts");
    expect(foliateFrame.getAttribute("sandbox")).toBe("allow-same-origin");

    const safeFrame = document.createElement("iframe");
    safeFrame.setAttribute("sandbox", "allow-same-origin");
    expect(safeFrame.getAttribute("sandbox")).toBe("allow-same-origin");
  });
});
