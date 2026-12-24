import { t } from "../i18n/index.js";

const cache = new Map();

async function getIconSvg(name) {
  if (!cache.has(name)) {
    const res = await fetch(`./assets/icons/${name}.svg`);
    if (res && res.ok === false) {
      throw new Error(t("icons.loadFailed", { name }));
    }
    const svg = await res.text();
    cache.set(name, svg);
  }
  return cache.get(name);
}

export async function loadIcons(root = document) {
  const elements = root.querySelectorAll("[data-icon]");

  await Promise.all(
    Array.from(elements).map(async (el) => {
      const name = el.dataset.icon;
      const svg = await getIconSvg(name);
      el.innerHTML = svg;
      el.dataset.iconLoaded = name;
    }),
  );
}

/**
 * Rellena solo los iconos nuevos dentro de `root` (útil tras renderizar DOM
 * dinámico). No rechaza si un icono no está disponible.
 */
export async function applyIcons(root = document) {
  const elements = Array.from(root.querySelectorAll("[data-icon]")).filter(
    (el) => el.dataset.icon && el.dataset.iconLoaded !== el.dataset.icon,
  );
  return Promise.allSettled(
    elements.map(async (el) => {
      const name = el.dataset.icon;
      const svg = await getIconSvg(name);
      if (el.dataset.icon !== name) return;
      el.innerHTML = svg;
      el.dataset.iconLoaded = name;
    }),
  );
}
