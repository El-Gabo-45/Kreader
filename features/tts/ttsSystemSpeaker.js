/**
 * Respaldo ligero con SpeechSynthesis del navegador. Se usa cuando Piper/WASM
 * no está disponible o falla, o cuando el usuario elige la voz del sistema.
 */

export function isSystemSpeechSupported(scope = globalThis) {
  const synth = scope?.speechSynthesis;
  const Utterance = scope?.SpeechSynthesisUtterance;
  return Boolean(
    synth &&
    typeof synth.speak === "function" &&
    typeof synth.cancel === "function" &&
    typeof Utterance === "function",
  );
}

export function createSystemSpeaker({
  synth = typeof globalThis !== "undefined" ? globalThis.speechSynthesis : null,
  Utterance = typeof globalThis !== "undefined" ? globalThis.SpeechSynthesisUtterance : null,
  supported = null,
} = {}) {
  const isSupported =
    supported !== null
      ? Boolean(supported)
      : Boolean(synth && typeof synth.speak === "function" && typeof Utterance === "function");
  let active = null;

  function getVoices() {
    if (!isSupported) return [];
    try {
      const voices = synth.getVoices?.();
      return Array.isArray(voices) ? voices.slice() : [];
    } catch {
      return [];
    }
  }

  function speak(text, { voice = null, language = "es-ES", speed = 1 } = {}) {
    if (!isSupported) return Promise.resolve("error");
    const content = String(text ?? "").trim();
    if (!content) return Promise.resolve("ended");
    if (active) stop();

    return new Promise((resolve) => {
      let utterance;
      try {
        utterance = new Utterance(content);
      } catch {
        resolve("error");
        return;
      }
      utterance.lang = voice?.lang || language || "es-ES";
      if (voice) utterance.voice = voice;
      const rate = Number(speed);
      utterance.rate = Number.isFinite(rate) ? Math.min(Math.max(rate, 0.5), 2) : 1;
      utterance.pitch = 1;
      utterance.volume = 1;

      const entry = {
        utterance,
        done: false,
        paused: false,
        finish: (result) => {
          if (entry.done) return;
          entry.done = true;
          if (active === entry) active = null;
          resolve(result);
        },
      };
      utterance.onend = () => entry.finish("ended");
      utterance.onerror = (event) => {
        const reason = String(event?.error || "");
        if (reason === "interrupted" || reason === "canceled") entry.finish("stopped");
        else entry.finish("error");
      };
      active = entry;
      try {
        synth.speak(utterance);
      } catch {
        entry.finish("error");
      }
    });
  }

  function pause() {
    if (!isSupported || !active || active.done) return false;
    try {
      synth.pause?.();
      active.paused = true;
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (!isSupported || !active || active.done) return false;
    try {
      synth.resume?.();
      active.paused = false;
      return true;
    } catch {
      return false;
    }
  }

  function stop() {
    const entry = active;
    if (!entry) return false;
    active = null;
    try {
      synth.cancel?.();
    } catch {
      // ignore
    }
    entry.finish("stopped");
    return true;
  }

  function addVoicesChangedListener(listener) {
    if (!isSupported || typeof listener !== "function") return () => {};
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", listener);
      return () => {
        try {
          synth.removeEventListener?.("voiceschanged", listener);
        } catch {
          // ignore
        }
      };
    }
    const previous = synth.onvoiceschanged;
    const handler = (event) => {
      try {
        listener(event);
      } catch {
        // ignore
      }
    };
    synth.onvoiceschanged = handler;
    return () => {
      if (synth.onvoiceschanged === handler) synth.onvoiceschanged = previous || null;
    };
  }

  return {
    supported: isSupported,
    getVoices,
    speak,
    pause,
    resume,
    stop,
    addVoicesChangedListener,
    isSpeaking: () => Boolean(active && !active.done),
  };
}
