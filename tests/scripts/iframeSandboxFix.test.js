import { describe, expect, it } from "vite-plus/test";
import {
  installIframeSandboxFix,
  shouldDropIframeSandbox,
} from "../../shared/dom/iframeSandboxFix.js";

describe("iframeSandboxFix", () => {
  it("detecta únicamente la combinación peligrosa de foliate", () => {
    expect(shouldDropIframeSandbox("allow-same-origin allow-scripts")).toBe(true);
    expect(shouldDropIframeSandbox("allow-scripts allow-same-origin")).toBe(true);
    expect(shouldDropIframeSandbox("allow-same-origin")).toBe(false);
    expect(shouldDropIframeSandbox("allow-scripts")).toBe(false);
    expect(shouldDropIframeSandbox("")).toBe(false);
  });

  it("omite el sandbox combinado al crear iframes de foliate", () => {
    installIframeSandboxFix();
    const foliateFrame = document.createElement("iframe");
    foliateFrame.setAttribute("sandbox", "allow-same-origin allow-scripts");
    expect(foliateFrame.hasAttribute("sandbox")).toBe(false);

    const safeFrame = document.createElement("iframe");
    safeFrame.setAttribute("sandbox", "allow-same-origin");
    expect(safeFrame.getAttribute("sandbox")).toBe("allow-same-origin");
  });
});
