import { describe, it, expect, beforeEach, vi } from "vite-plus/test";
import {
  createSystemSpeaker,
  isSystemSpeechSupported,
} from "../../../features/tts/ttsSystemSpeaker.js";

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = "";
    this.voice = null;
    this.rate = 1;
    this.pitch = 1;
    this.volume = 1;
    this.onend = null;
    this.onerror = null;
  }
}

function makeSynth({ voices = [] } = {}) {
  const listeners = new Map();
  const synth = {
    voices,
    spoken: [],
    cancelled: 0,
    paused: 0,
    resumed: 0,
    getVoices: () => synth.voices,
    speak: (utterance) => synth.spoken.push(utterance),
    cancel: () => {
      synth.cancelled += 1;
    },
    pause: () => {
      synth.paused += 1;
    },
    resume: () => {
      synth.resumed += 1;
    },
    addEventListener: (type, handler) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener: (type, handler) => {
      listeners.get(type)?.delete(handler);
    },
    emit: (type) => {
      for (const handler of listeners.get(type) || []) handler({ type });
    },
    listeners,
  };
  return synth;
}

describe("ttsSystemSpeaker", () => {
  let synth;
  let speaker;

  beforeEach(() => {
    synth = makeSynth({
      voices: [
        { name: "Español", lang: "es-ES", voiceURI: "es" },
        { name: "English", lang: "en-US", voiceURI: "en" },
      ],
    });
    speaker = createSystemSpeaker({ synth, Utterance: FakeUtterance });
  });

  it("detecta soporte y devuelve voces disponibles", () => {
    expect(isSystemSpeechSupported({})).toBe(false);
    expect(
      isSystemSpeechSupported({
        speechSynthesis: synth,
        SpeechSynthesisUtterance: FakeUtterance,
      }),
    ).toBe(true);
    expect(speaker.supported).toBe(true);
    expect(speaker.getVoices()).toHaveLength(2);
    const broken = createSystemSpeaker({
      synth: {
        ...synth,
        getVoices: () => {
          throw new Error("x");
        },
      },
      Utterance: FakeUtterance,
    });
    expect(broken.getVoices()).toEqual([]);
    const unsupported = createSystemSpeaker({ synth: null, Utterance: null });
    expect(unsupported.supported).toBe(false);
    expect(unsupported.getVoices()).toEqual([]);
  });

  it("lee texto con la voz, idioma y velocidad indicados", async () => {
    const promise = speaker.speak("Hola mundo", {
      voice: synth.voices[0],
      language: "es-ES",
      speed: 3,
    });
    expect(speaker.isSpeaking()).toBe(true);
    const utterance = synth.spoken[0];
    expect(utterance.text).toBe("Hola mundo");
    expect(utterance.voice).toBe(synth.voices[0]);
    expect(utterance.lang).toBe("es-ES");
    expect(utterance.rate).toBe(2);
    expect(utterance.pitch).toBe(1);
    expect(utterance.volume).toBe(1);
    utterance.onend();
    await expect(promise).resolves.toBe("ended");
    expect(speaker.isSpeaking()).toBe(false);
  });

  it("normaliza velocidad, idioma por defecto y texto vacío", async () => {
    await expect(speaker.speak("   ")).resolves.toBe("ended");
    const promise = speaker.speak("Test", { speed: "no-numero" });
    const utterance = synth.spoken[0];
    expect(utterance.lang).toBe("es-ES");
    expect(utterance.rate).toBe(1);
    utterance.onend();
    await expect(promise).resolves.toBe("ended");
  });

  it("traduce errores de SpeechSynthesis a resultados del reproductor", async () => {
    const promise = speaker.speak("Falla");
    synth.spoken[0].onerror({ error: "synthesis-failed" });
    await expect(promise).resolves.toBe("error");

    const cancelledPromise = speaker.speak("Cancelada");
    synth.spoken[1].onerror({ error: "interrupted" });
    await expect(cancelledPromise).resolves.toBe("stopped");

    const canceledPromise = speaker.speak("Cancelada 2");
    synth.spoken[2].onerror({ error: "canceled" });
    await expect(canceledPromise).resolves.toBe("stopped");
  });

  it("cancela la locución anterior al iniciar otra y al detener", async () => {
    const first = speaker.speak("Primera");
    const second = speaker.speak("Segunda");
    await expect(first).resolves.toBe("stopped");
    expect(synth.cancelled).toBeGreaterThan(0);
    expect(speaker.stop()).toBe(true);
    await expect(second).resolves.toBe("stopped");
    expect(speaker.stop()).toBe(false);
  });

  it("pausa, reanuda y no actúa si no está leyendo", async () => {
    expect(speaker.pause()).toBe(false);
    expect(speaker.resume()).toBe(false);
    const promise = speaker.speak("Pausable");
    expect(speaker.pause()).toBe(true);
    expect(synth.paused).toBe(1);
    expect(speaker.resume()).toBe(true);
    expect(synth.resumed).toBe(1);
    synth.spoken[0].onend();
    return expect(promise).resolves.toBe("ended");
  });

  it("soporta voces cambiadas con addEventListener o onvoiceschanged y limpia el listener", async () => {
    const listener = vi.fn();
    const unsubscribe = speaker.addVoicesChangedListener(listener);
    synth.emit("voiceschanged");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    synth.emit("voiceschanged");
    expect(listener).toHaveBeenCalledTimes(1);

    const noAdd = makeSynth();
    delete noAdd.addEventListener;
    delete noAdd.removeEventListener;
    const previousHandler = () => {};
    noAdd.onvoiceschanged = previousHandler;
    const fallbackSpeaker = createSystemSpeaker({ synth: noAdd, Utterance: FakeUtterance });
    const fallbackListener = vi.fn();
    const off = fallbackSpeaker.addVoicesChangedListener(fallbackListener);
    noAdd.onvoiceschanged({});
    expect(fallbackListener).toHaveBeenCalledTimes(1);
    off();
    expect(noAdd.onvoiceschanged).toBe(previousHandler);

    const unsupported = createSystemSpeaker({ synth: null, Utterance: null });
    expect(typeof unsupported.addVoicesChangedListener(listener)).toBe("function");
    await expect(unsupported.speak("hola")).resolves.toBe("error");
    expect(unsupported.pause()).toBe(false);
    expect(unsupported.resume()).toBe(false);
    expect(unsupported.stop()).toBe(false);
  });

  it("maneja excepciones de la API del sistema", async () => {
    const brokenSynth = {
      ...synth,
      speak: () => {
        throw new Error("speak falla");
      },
      pause: () => {
        throw new Error("pause falla");
      },
      resume: () => {
        throw new Error("resume falla");
      },
      cancel: () => {
        throw new Error("cancel falla");
      },
    };
    const brokenSpeaker = createSystemSpeaker({
      synth: brokenSynth,
      Utterance: FakeUtterance,
    });
    await expect(brokenSpeaker.speak("Hola")).resolves.toBe("error");

    const throwingSynth = makeSynth();
    throwingSynth.cancel = () => {
      throw new Error("cancel");
    };
    const speaker2 = createSystemSpeaker({ synth: throwingSynth, Utterance: FakeUtterance });
    const pending = speaker2.speak("Hola");
    expect(speaker2.stop()).toBe(true);
    await expect(pending).resolves.toBe("stopped");
  });
});
