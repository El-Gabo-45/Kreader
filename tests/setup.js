/* Entorno jsdom + stubs de APIs del navegador que faltan en jsdom
   (pdf.js worker, Coloris, IntersectionObserver, matchMedia, scrollIntoView, etc.) */

// --- matchMedia ---
window.matchMedia =
  window.matchMedia ||
  function () {
    return {
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  };

// --- IntersectionObserver (no-op: dispara callback como intersectando) ---
window.IntersectionObserver = class IntersectionObserver {
  constructor(cb) {
    this.cb = cb;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
};

// --- scrollIntoView no-op ---
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || function () {};

// --- getClientRects / getBoundingClientRect por defecto ---
Element.prototype.getBoundingClientRect =
  Element.prototype.getBoundingClientRect ||
  function () {
    return {
      left: 0,
      top: 0,
      width: 0,
      height: 0,
      right: 0,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => {},
    };
  };
Element.prototype.getClientRects =
  Element.prototype.getClientRects ||
  function () {
    return [];
  };

// --- Stubs de pdf.js eliminados: document.js lee de window.pdfjsLib ahora ---

// --- Coloris global (si existe se respeta, si no, no-op) ---
if (typeof window.Coloris === "undefined") {
  window.Coloris = function () {
    return {};
  };
}

// --- localStorage en memoria ---
const localStorageStore = {};
Object.defineProperty(window, "localStorage", {
  value: {
    getItem: (k) => localStorageStore[k] || null,
    setItem: (k, v) => {
      localStorageStore[k] = String(v);
    },
    removeItem: (k) => {
      delete localStorageStore[k];
    },
    clear: () => {
      Object.keys(localStorageStore).forEach((k) => {
        delete localStorageStore[k];
      });
    },
  },
  writable: false,
});

// --- document.fonts (usado por pdf.js text layer) ---
if (!document.fonts) {
  document.fonts = { ready: Promise.resolve() };
}

// --- window.getSelection no-op ---
if (!window.getSelection) {
  window.getSelection = () => ({
    isCollapsed: true,
    rangeCount: 0,
    getRangeAt: () => ({}),
    removeAllRanges: () => {},
  });
}

// --- SpeechSynthesis no-op (los tests de TTS inyectan su propio doble) ---
if (typeof window.SpeechSynthesisUtterance !== "function") {
  window.SpeechSynthesisUtterance = class SpeechSynthesisUtterance {
    constructor(text = "") {
      this.text = String(text);
    }
  };
}
if (!window.speechSynthesis) {
  const synth = {
    getVoices: () => [],
    speak: () => {},
    cancel: () => {},
    pause: () => {},
    resume: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  Object.defineProperty(window, "speechSynthesis", {
    value: synth,
    configurable: true,
  });
}

// --- caches no-op (los tests inyectan Cache Storage o usan memoria) ---
if (typeof globalThis.caches === "undefined") {
  globalThis.caches = {
    async open() {
      return {
        async match() {
          return undefined;
        },
        async put() {},
        async delete() {
          return false;
        },
      };
    },
    async keys() {
      return [];
    },
    async delete() {
      return false;
    },
  };
}
