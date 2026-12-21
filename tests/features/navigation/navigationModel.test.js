import { describe, it, expect } from "vite-plus/test";
import {
  clampPageNumber,
  flattenTocEntries,
  isEditableTarget,
} from "../../../features/navigation/navigationModel.js";

describe("navigationModel", () => {
  it("clampa páginas dentro del rango del documento", () => {
    expect(clampPageNumber(0, 5)).toBe(1);
    expect(clampPageNumber(3, 5)).toBe(3);
    expect(clampPageNumber(99, 5)).toBe(5);
    expect(clampPageNumber(NaN, 5)).toBe(1);
  });

  it("aplana TOC EPUB y outline PDF conservando profundidad", () => {
    expect(
      flattenTocEntries([
        { label: "Uno", href: "1.xhtml" },
        {
          label: "Dos",
          href: "2.xhtml",
          subitems: [{ label: "Dos.A", href: "2.xhtml#a" }],
        },
      ]),
    ).toEqual([
      { label: "Uno", href: "1.xhtml", dest: null, depth: 0 },
      { label: "Dos", href: "2.xhtml", dest: null, depth: 0 },
      { label: "Dos.A", href: "2.xhtml#a", dest: null, depth: 1 },
    ]);

    expect(
      flattenTocEntries([{ title: "Intro", dest: "intro", items: [{ title: "Sub", dest: [1] }] }]),
    ).toEqual([
      { label: "Intro", href: null, dest: "intro", depth: 0 },
      { label: "Sub", href: null, dest: [1], depth: 1 },
    ]);
  });

  it("detecta inputs y elementos editables", () => {
    const input = document.createElement("input");
    const div = document.createElement("div");
    div.setAttribute("contenteditable", "true");
    const span = document.createElement("span");
    div.appendChild(span);
    document.body.append(input, div);

    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(span)).toBe(true);
    expect(isEditableTarget(document.body)).toBe(false);
  });
});
