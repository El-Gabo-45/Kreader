import { describe, expect, it } from "vite-plus/test";
import {
  getUserFontFormat,
  getUserFontId,
  getUserFontStyle,
  hasUserFontSignature,
} from "../../../shared/storage/userFontStore.js";

function bufferFromText(value) {
  return Uint8Array.from([...value].map((character) => character.charCodeAt(0))).buffer;
}

describe("userFontStore", () => {
  it("accepts only supported font extensions and matching file signatures", () => {
    const format = getUserFontFormat("font.WOFF2");
    expect(format.cssFormat).toBe("woff2");
    expect(hasUserFontSignature(bufferFromText("wOF2font-data"), format)).toBe(true);
    expect(hasUserFontSignature(bufferFromText("not-a-font"), format)).toBe(false);
    expect(getUserFontFormat("font.svg")).toBeNull();
  });

  it("encodes and parses validated IDs for persisted font settings", () => {
    const style = getUserFontStyle("a1b2-c3d4");
    expect(style).toBe("user:a1b2-c3d4");
    expect(getUserFontId(style)).toBe("a1b2-c3d4");
    expect(getUserFontId("user:../settings")).toBeNull();
    expect(getUserFontStyle("../../bad")).toBe("");
  });
});
