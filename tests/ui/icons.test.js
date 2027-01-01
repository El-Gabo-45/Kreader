import { describe, it, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");

const REDESIGNED_ICONS = [
  "rotate.svg",
  "rotate-left.svg",
  "rotate-right.svg",
  "underline.svg",
  "grab.svg",
  "sign.svg",
  "highlighter.svg",
  "pagesview.svg",
  "pages.svg",
  "list.svg",
  "dictionary.svg",
  "flashcards.svg",
];

describe("iconos de la barra", () => {
  it.each(REDESIGNED_ICONS)("%s es un SVG de trazo sobrio y sin relleno", (icon) => {
    const svg = read(`public/assets/icons/${icon}`);
    expect(svg).toMatch(/<svg[^>]*fill="none"/);
    expect(svg).toMatch(/<svg[^>]*stroke="currentColor"/);
    expect(svg).toMatch(/stroke-width="1\.8"/);
  });

  it("la barra no rellena los trazos de los iconos", () => {
    const css = read("styles/components/toolbar.css");
    expect(css).toMatch(/\.toolbar__button svg\s*{[^}]*fill:\s*none;/s);
    expect(css).toMatch(/\.toolbar__button svg\s*{[^}]*stroke:\s*currentColor;/s);
  });

  it.each([
    "library.svg",
    "shelf.svg",
    "folder.svg",
    "book-open.svg",
    "grid.svg",
    "heart.svg",
    "refresh.svg",
    "more.svg",
    "drop.svg",
    "close.svg",
  ])("%s existe y usa trazo con currentColor", (icon) => {
    const svg = read(`public/assets/icons/${icon}`);
    expect(svg).toContain("<svg");
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('fill="none"');
  });
});
