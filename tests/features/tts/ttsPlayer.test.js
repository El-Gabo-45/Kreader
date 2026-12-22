import { describe, it, expect, beforeEach, vi } from "vite-plus/test";
import { createTtsPlayer } from "../../../features/tts/ttsPlayer.js";

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

class FakeSource {
  constructor(context) {
    this.context = context;
    this.buffer = null;
    this.destination = null;
    this.onended = null;
    this.started = null;
    this.stopped = false;
  }
  connect(destination) {
    this.destination = destination;
  }
  start(when = 0, offset = 0) {
    this.started = { when, offset };
    if (this.context.autoEnd) queueMicrotask(() => this.onended?.());
  }
  stop() {
    this.stopped = true;
  }
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = "suspended";
    this.destination = { id: "dest" };
    this.sources = [];
    this.resumeCalls = 0;
    this.closed = false;
    this.autoEnd = false;
    this.failResume = false;
  }
  async resume() {
    this.resumeCalls += 1;
    if (this.failResume) throw new Error("no permitido");
    this.state = "running";
  }
  async close() {
    this.closed = true;
  }
  createBuffer(channels, length, rate) {
    const data = new Float32Array(length);
    return {
      numberOfChannels: channels,
      length,
      sampleRate: rate,
      duration: length / rate,
      getChannelData: () => data,
      copyToChannel: (source) => data.set(source),
      data,
    };
  }
  createBufferSource() {
    const source = new FakeSource(this);
    this.sources.push(source);
    return source;
  }
}

describe("ttsPlayer", () => {
  let context;
  let player;

  beforeEach(() => {
    context = new FakeAudioContext();
    player = createTtsPlayer({ context });
  });

  it("reproduce muestras, crea el buffer y resuelve al terminar", async () => {
    expect(player.isPlaying()).toBe(false);
    const samples = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    const promise = player.play(samples, 2);
    await flush();
    expect(context.resumeCalls).toBe(1);
    expect(context.sources).toHaveLength(1);
    const source = context.sources[0];
    expect(source.started).toEqual({ when: 0, offset: 0 });
    expect(source.buffer.duration).toBe(2);
    expect(source.destination).toBe(context.destination);
    expect(Array.from(source.buffer.data)).toEqual(Array.from(samples));
    expect(player.isPlaying()).toBe(true);

    source.onended();
    await expect(promise).resolves.toBe("ended");
    expect(player.isPlaying()).toBe(false);
  });

  it("pausa, reanuda desde el desplazamiento y detiene", async () => {
    const samples = new Float32Array(8);
    const promise = player.play(samples, 4);
    await flush();
    const firstSource = context.sources[0];
    context.currentTime = 0.75;
    expect(player.pause()).toBe(true);
    expect(firstSource.stopped).toBe(true);
    expect(player.isPaused()).toBe(true);
    expect(player.pause()).toBe(false);

    expect(await player.resume()).toBe(true);
    expect(context.sources).toHaveLength(2);
    expect(context.sources[1].started).toEqual({ when: 0, offset: 0.75 });
    expect(player.isPlaying()).toBe(true);
    expect(await player.resume()).toBe(false);

    expect(player.stop()).toBe(true);
    await expect(promise).resolves.toBe("stopped");
    expect(player.isPaused()).toBe(false);
    expect(player.stop()).toBe(false);
  });

  it("clampa el desplazamiento y termina si se pausa al final", async () => {
    const promise = player.play(new Float32Array(10), 5);
    await flush();
    context.currentTime = 99;
    expect(player.pause()).toBe(true);
    expect(await player.resume()).toBe(true);
    await expect(promise).resolves.toBe("ended");
    expect(context.sources).toHaveLength(1);
  });

  it("maneja AudioContext ausente, unlock y destroy", async () => {
    const noAudio = createTtsPlayer({ context: null, AudioContextClass: null });
    expect(await noAudio.unlock()).toBe(false);
    expect(player.unlock()).toBeTruthy();
    await expect(player.unlock()).resolves.toBe(true);
    expect(context.resumeCalls).toBe(1);
    context.state = "suspended";
    context.failResume = true;
    await expect(player.unlock()).resolves.toBe(false);
    context.failResume = false;

    const pending = player.play(new Float32Array([0.1]), 1);
    await flush();
    player.destroy();
    await expect(pending).resolves.toBe("stopped");
    expect(context.closed).toBe(true);
    expect(player.getContext()).toBeNull();
  });

  it("ignora audio vacío y errores de BufferSource", async () => {
    await expect(player.play(new Float32Array(0), 22050)).resolves.toBe("ended");
    const brokenContext = new FakeAudioContext();
    brokenContext.createBufferSource = () => ({
      connect() {},
      start() {
        throw new Error("fallo");
      },
      stop() {},
    });
    const brokenPlayer = createTtsPlayer({ context: brokenContext });
    await expect(brokenPlayer.play(new Float32Array(2), 1)).resolves.toBe("error");
  });

  it("usa el AudioContext global cuando no se inyecta contexto", async () => {
    const OriginalAudioContext = globalThis.AudioContext;
    const instances = [];
    class GlobalAudioContext extends FakeAudioContext {
      constructor() {
        super();
        instances.push(this);
      }
    }
    globalThis.AudioContext = GlobalAudioContext;
    try {
      const globalPlayer = createTtsPlayer();
      await expect(globalPlayer.unlock()).resolves.toBe(true);
      expect(instances).toHaveLength(1);
      globalPlayer.destroy();
      expect(instances[0].closed).toBe(true);
    } finally {
      globalThis.AudioContext = OriginalAudioContext;
    }
  });

  it("usa la copia de respaldo si copyToChannel falla", async () => {
    const failingContext = new FakeAudioContext();
    const originalCreate = failingContext.createBuffer.bind(failingContext);
    failingContext.createBuffer = (...args) => {
      const buffer = originalCreate(...args);
      buffer.copyToChannel = () => {
        throw new Error("no soportado");
      };
      return buffer;
    };
    const fallbackPlayer = createTtsPlayer({ context: failingContext });
    const pending = fallbackPlayer.play(new Float32Array([0.5, 0.5]), 2);
    await flush();
    expect(Array.from(failingContext.sources[0].buffer.data)).toEqual([0.5, 0.5]);
    failingContext.sources[0].onended();
    await expect(pending).resolves.toBe("ended");
  });

  it("usa getChannelData si el buffer no implementa copyToChannel", async () => {
    const contextWithoutCopy = new FakeAudioContext();
    const originalCreate = contextWithoutCopy.createBuffer.bind(contextWithoutCopy);
    contextWithoutCopy.createBuffer = (...args) => {
      const buffer = originalCreate(...args);
      delete buffer.copyToChannel;
      return buffer;
    };
    const playerWithoutCopy = createTtsPlayer({ context: contextWithoutCopy });
    const pending = playerWithoutCopy.play(new Float32Array([0.25]), 1);
    await flush();
    expect(Array.from(contextWithoutCopy.sources[0].buffer.data)).toEqual([0.25]);
    contextWithoutCopy.sources[0].onended();
    await expect(pending).resolves.toBe("ended");
  });

  it("rechaza reproducir sin Web Audio", async () => {
    const noAudio = createTtsPlayer({ context: null, AudioContextClass: null });
    await expect(noAudio.play(new Float32Array([1]), 1)).rejects.toThrow(/Web Audio/);
  });

  it("maneja callbacks onended ausentes o repetidos", async () => {
    const promise = player.play(new Float32Array([0.1, 0.2]), 2);
    await flush();
    const source = context.sources[0];
    source.onended();
    source.onended();
    await expect(promise).resolves.toBe("ended");
    expect(vi.isMockFunction(source.stop)).toBe(false);
  });
});
