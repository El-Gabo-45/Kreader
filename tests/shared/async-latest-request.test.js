import { describe, expect, it } from "vite-plus/test";
import { createLatestRequestController } from "../../shared/async/latestRequest.js";

describe("createLatestRequestController", () => {
  it("cancela la petición anterior y solo considera vigente la última", () => {
    const requests = createLatestRequestController();
    const first = requests.begin();
    const second = requests.begin();

    expect(first.signal.aborted).toBe(true);
    expect(first.isCurrent()).toBe(false);
    expect(second.signal.aborted).toBe(false);
    expect(second.isCurrent()).toBe(true);
  });

  it("permite finalizar sin invalidar el resultado actual", () => {
    const requests = createLatestRequestController();
    const current = requests.begin();

    current.finish();

    expect(current.isCurrent()).toBe(true);
  });

  it("invalida y cancela la petición activa", () => {
    const requests = createLatestRequestController();
    const current = requests.begin();

    requests.invalidate();

    expect(current.signal.aborted).toBe(true);
    expect(current.isCurrent()).toBe(false);
  });

  it("permite cancelar manualmente una petición", () => {
    const requests = createLatestRequestController();
    const current = requests.begin();

    current.abort();

    expect(current.signal.aborted).toBe(true);
    expect(current.isCurrent()).toBe(false);
  });
});
