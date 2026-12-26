/**
 * foliate-js crea los iframes del libro con
 * `sandbox="allow-same-origin allow-scripts"`. Esa combinación no aísla el
 * contenido y los navegadores basados en Chromium muestran un aviso al cargar
 * el EPUB. Como Kreader necesita ambos permisos para paginar, buscar y anotar,
 * se omite ese atributo concreto en lugar de mantener una sandbox ineficaz.
 */

const FOLIATE_SANDBOX_TOKENS = ["allow-same-origin", "allow-scripts"];
const PATCH_MARKER = "__kreaderIframeSandboxFix";

export function shouldDropIframeSandbox(value) {
  const tokens = String(value ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (
    tokens.length === FOLIATE_SANDBOX_TOKENS.length &&
    FOLIATE_SANDBOX_TOKENS.every((token) => tokens.includes(token))
  );
}

export function installIframeSandboxFix() {
  if (typeof HTMLIFrameElement === "undefined") return false;
  const proto = HTMLIFrameElement.prototype;
  if (proto[PATCH_MARKER] || typeof proto.setAttribute !== "function") return true;
  const originalSetAttribute = proto.setAttribute;
  try {
    Object.defineProperty(proto, PATCH_MARKER, { value: true, configurable: true });
  } catch {
    return false;
  }
  proto.setAttribute = function patchedSetAttribute(name, value) {
    const attribute = String(name).toLowerCase();
    if (attribute === "sandbox" && shouldDropIframeSandbox(value)) {
      return undefined;
    }
    return originalSetAttribute.call(this, name, value);
  };
  return true;
}
