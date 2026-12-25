/**
 * Expande parciales HTML incluidos con `<!-- @include ruta/parcial.html -->`.
 * Se usa tanto en el plugin de Vite como en los tests que leen index.html.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

const INCLUDE_RE = /<!--\s*@include\s+([^\s]+)\s*-->/g;
const MAX_DEPTH = 12;

function resolveInside(baseDir, reference, rootDir) {
  const resolved = path.resolve(baseDir, reference);
  const root = path.resolve(rootDir);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Parcial HTML fuera del proyecto: ${reference}`);
  }
  return resolved;
}

export function inlineHtmlPartials(html, { baseDir, rootDir = baseDir } = {}) {
  const startDir = path.resolve(baseDir || process.cwd());
  const root = path.resolve(rootDir || startDir);

  function expand(source, currentDir, depth) {
    if (depth > MAX_DEPTH) {
      throw new Error("Demasiados niveles de inclusión de parciales HTML.");
    }
    return source.replace(INCLUDE_RE, (_match, reference) => {
      const filePath = resolveInside(currentDir, reference, root);
      const content = readFileSync(filePath, "utf8");
      return expand(content, path.dirname(filePath), depth + 1);
    });
  }

  return expand(html, startDir, 0);
}
