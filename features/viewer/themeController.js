export function initTheme() {
  const btn = document.querySelector(".toolbar__button--themeswitch");
  const moon = document.querySelector("#moon") || btn?.querySelector('[data-icon="moon"]');
  const sun = document.querySelector("#sun") || btn?.querySelector('[data-icon="sun"]');

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

  function applyTheme(isDark) {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    document.body.classList.toggle("dark-mode", isDark);

    if (moon) moon.style.display = isDark ? "none" : "block";
    if (sun) sun.style.display = isDark ? "block" : "none";

    if (btn) {
      btn.setAttribute("aria-pressed", String(isDark));
      btn.setAttribute("aria-label", isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro");
      btn.title = isDark ? "Tema claro" : "Tema oscuro";
    }
  }

  function handleSystemChange(e) {
    applyTheme(e.matches);
  }

  applyTheme(prefersDark.matches);

  prefersDark.addEventListener("change", handleSystemChange);

  btn?.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";

    applyTheme(!isDark);

    prefersDark.removeEventListener("change", handleSystemChange);
  });
}
