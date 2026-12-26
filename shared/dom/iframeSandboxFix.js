/**
 * Foliate necesita `allow-same-origin allow-scripts` para ejecutar su runtime
 * dentro de los capítulos EPUB. Esta función preserva el valor original.
 */
export function restrictFoliateSandbox(value) {
  return String(value ?? "");
}

/**
 * No-op: se mantiene por compatibilidad con el código existente.
 * Foliate gestiona su propia sandbox; no se modifica.
 */
export function installIframeSandboxFix() {
  return false;
}
