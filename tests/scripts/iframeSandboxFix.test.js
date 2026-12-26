import { describe, expect, it } from "vite-plus/test";
import {
  installIframeSandboxFix,
  restrictFoliateSandbox,
} from "../../shared/dom/iframeSandboxFix.js";

describe("iframeSandboxFix", () => {
  it("preserva la sandbox original de foliate", () => {
    expect(restrictFoliateSandbox("allow-same-origin allow-scripts")).toBe(
      "allow-same-origin allow-scripts",
    );
    expect(restrictFoliateSandbox("allow-scripts allow-same-origin")).toBe(
      "allow-scripts allow-same-origin",
    );
  });

  it("no modifica otras políticas sandbox", () => {
    expect(restrictFoliateSandbox("allow-same-origin")).toBe("allow-same-origin");
    expect(restrictFoliateSandbox("allow-scripts")).toBe("allow-scripts");
    expect(restrictFoliateSandbox("")).toBe("");
  });

  it("no modifica el DOM (foliate gestiona su propia sandbox)", () => {
    expect(installIframeSandboxFix()).toBe(false);
  });
});
