/**
 * Reproductor de audio para los fragmentos sintetizados con Web Audio.
 * Soporta pausa y reanudación conservando el desplazamiento actual, parada
 * inmediata y velocidad de reproducción (la velocidad del habla ya se aplica
 * en la síntesis Piper).
 */

import { t } from "../../shared/i18n/index.js";

export function createTtsPlayer({
  AudioContextClass = (typeof globalThis !== "undefined" &&
    (globalThis.AudioContext || globalThis.webkitAudioContext)) ||
    null,
  context = null,
} = {}) {
  let audioContext = context || null;
  let current = null;

  function ensureContext() {
    if (audioContext) return audioContext;
    if (typeof AudioContextClass !== "function") {
      throw new Error(t("tts.webAudioUnavailable"));
    }
    audioContext = new AudioContextClass();
    return audioContext;
  }

  async function unlock() {
    try {
      const ctx = ensureContext();
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        await ctx.resume();
      }
      return true;
    } catch {
      return false;
    }
  }

  function startSource(entry, offset) {
    const ctx = audioContext;
    const safeOffset = Math.max(0, Math.min(offset || 0, entry.duration));
    if (safeOffset >= entry.duration && entry.duration > 0) {
      entry.finish("ended");
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = entry.buffer;
    if (source.connect) source.connect(ctx.destination);
    entry.source = source;
    entry.paused = false;
    const thisSource = source;
    source.onended = () => {
      if (current === entry && entry.source === thisSource && !entry.done && !entry.paused) {
        entry.finish("ended");
      }
    };
    source.start(0, safeOffset);
    entry.offset = safeOffset;
    entry.startedAt = Number(ctx.currentTime) || 0;
  }

  async function play(samples, sampleRate) {
    if (!samples || samples.length === 0) return "ended";
    const ctx = ensureContext();
    if (typeof ctx.resume === "function") {
      try {
        await ctx.resume();
      } catch {
        // Algunos navegadores rechazan resume hasta el gesto del usuario.
      }
    }
    const rate = Number(sampleRate) || 22050;
    const buffer = ctx.createBuffer(1, samples.length, rate);
    if (typeof buffer.copyToChannel === "function") {
      try {
        buffer.copyToChannel(samples, 0);
      } catch {
        buffer.getChannelData(0).set(samples);
      }
    } else if (typeof buffer.getChannelData === "function") {
      buffer.getChannelData(0).set(samples);
    }
    const duration = Number.isFinite(Number(buffer.duration))
      ? Number(buffer.duration)
      : samples.length / rate;

    return new Promise((resolve) => {
      const entry = {
        buffer,
        duration,
        source: null,
        startedAt: 0,
        offset: 0,
        paused: false,
        done: false,
        resolve,
        finish: (result) => {
          if (entry.done) return;
          entry.done = true;
          if (current === entry) current = null;
          resolve(result);
        },
      };
      current = entry;
      try {
        startSource(entry, 0);
      } catch {
        entry.finish("error");
      }
    });
  }

  function pause() {
    const entry = current;
    if (!entry || entry.done || entry.paused) return false;
    const elapsed = Math.max(0, (Number(audioContext?.currentTime) || 0) - entry.startedAt);
    entry.offset = Math.min((entry.offset || 0) + elapsed, entry.duration);
    entry.paused = true;
    const source = entry.source;
    if (source) {
      try {
        source.stop();
      } catch {
        // La fuente pudo terminar justo antes de pausar.
      }
    }
    return true;
  }

  async function resume() {
    const entry = current;
    if (!entry || entry.done || !entry.paused) return false;
    const ctx = ensureContext();
    if (typeof ctx.resume === "function") {
      try {
        await ctx.resume();
      } catch {
        // Se intenta reanudar la fuente aunque el contexto siga suspendido.
      }
    }
    if (!current || current !== entry || entry.done || !entry.paused) return false;
    try {
      startSource(entry, entry.offset);
    } catch {
      entry.finish("error");
    }
    return true;
  }

  function stop() {
    const entry = current;
    if (!entry) return false;
    current = null;
    entry.paused = true;
    const source = entry.source;
    if (source) {
      try {
        source.stop();
      } catch {
        // ignore
      }
    }
    entry.finish("stopped");
    return true;
  }

  function destroy() {
    stop();
    if (audioContext) {
      try {
        audioContext.close?.();
      } catch {
        // El contexto pudo estar ya cerrado.
      }
    }
    audioContext = null;
  }

  return {
    unlock,
    play,
    pause,
    resume,
    stop,
    destroy,
    isPlaying: () => Boolean(current && !current.paused && !current.done),
    isPaused: () => Boolean(current && current.paused && !current.done),
    getContext: () => audioContext,
  };
}
