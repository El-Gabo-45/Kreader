/**
 * Restringe la sandbox insegura que foliate-js asigna a los capítulos EPUB.
 *
 * `allow-scripts` + `allow-same-origin` permite que un documento del mismo
 * origen escape de su sandbox. Kreader necesita conservar el origen para
 * paginar/anotar, pero no necesita ejecutar JavaScript del EPUB.
 */
const PATCH_MARKER = "__kreaderEpubSandboxPolicy";
const FOLIATE_SANDBOX_TOKENS = new Set(["allow-same-origin", "allow-scripts"]);

export function restrictFoliateSandbox(value) {
  const tokens = String(value ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const normalized = new Set(tokens.map((token) => token.toLowerCase()));

  if ([...FOLIATE_SANDBOX_TOKENS].every((token) => normalized.has(token))) {
    return "allow-same-origin";
  }

  return String(value ?? "");
}

/**
 * Instala una intercepción limitada a la combinación exacta usada por
 * foliate-js. Los demás iframes y atributos sandbox no se modifican.
 */
export function installIframeSandboxFix() {
  if (typeof HTMLIFrameElement === "undefined") return false;
  const proto = HTMLIFrameElement.prototype;
  if (proto[PATCH_MARKER]) return true;
  if (typeof proto.setAttribute !== "function") return false;

  const originalSetAttribute = proto.setAttribute;
  const patchedSetAttribute = function setAttributeWithEpubSandbox(name, value) {
    const attribute = String(name).toLowerCase();
    if (attribute === "sandbox") {
      const restrictedValue = restrictFoliateSandbox(value);
      return originalSetAttribute.call(this, name, restrictedValue);
    }
    return originalSetAttribute.call(this, name, value);
  };

  try {
    Object.defineProperty(proto, "setAttribute", {
      configurable: true,
      writable: true,
      value: patchedSetAttribute,
    });
    Object.defineProperty(proto, PATCH_MARKER, {
      configurable: false,
      enumerable: false,
      value: true,
    });
  } catch {
    try {
      proto.setAttribute = originalSetAttribute;
    } catch {
      // El entorno puede congelar prototipos; en ese caso no fingimos instalarlo.
    }
    return false;
  }

  return true;
}
