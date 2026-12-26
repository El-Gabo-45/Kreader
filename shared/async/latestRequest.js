/**
 * Coordina operaciones asíncronas donde solo el resultado más reciente puede
 * modificar la interfaz (por ejemplo, abrir documentos rápidamente).
 * Al iniciar una nueva operación, cancela la señal de la anterior.
 */
export function createLatestRequestController() {
  let sequence = 0;
  let activeController = null;

  return {
    begin() {
      activeController?.abort();

      const controller = new AbortController();
      const requestSequence = ++sequence;
      activeController = controller;

      return {
        id: requestSequence,
        signal: controller.signal,
        isCurrent: () =>
          requestSequence === sequence && !controller.signal.aborted,
        finish() {
          if (activeController === controller) activeController = null;
        },
        abort() {
          controller.abort();
        },
      };
    },

    invalidate() {
      sequence += 1;
      activeController?.abort();
      activeController = null;
    },
  };
}
