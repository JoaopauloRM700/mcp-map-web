(() => {
  type ChromeLike = {
    runtime: {
      lastError?: { message?: string };
      sendMessage: (message: unknown, callback?: (response: unknown) => void) => void;
    };
  };

  type ObserverConfig = {
    collectorUrl: string;
    allowedOrigins: string[];
    snapshotIntervalMs: number;
    captureInputValues: boolean;
  };

  type ConfigResponse = {
    ok?: boolean;
    config?: ObserverConfig;
    currentOrigin?: string;
    error?: string;
  };

  const chromeApi = (globalThis as unknown as { chrome: ChromeLike }).chrome;
  const collectorInput = document.getElementById("collector") as HTMLInputElement;
  const originsInput = document.getElementById("origins") as HTMLTextAreaElement;
  const intervalInput = document.getElementById("interval") as HTMLInputElement;
  const captureInputValuesInput = document.getElementById("capture-input-values") as HTMLInputElement;
  const saveButton = document.getElementById("save") as HTMLButtonElement;
  const allowCurrentButton = document.getElementById("allow-current") as HTMLButtonElement;
  const status = document.getElementById("status") as HTMLDivElement;

  void load();
  saveButton.addEventListener("click", () => void save());
  allowCurrentButton.addEventListener("click", () => void allowCurrentOrigin());

  async function load(): Promise<void> {
    const response = await sendRuntimeMessage<ConfigResponse>({ type: "observer:get-popup-config" });
    if (!response?.ok || !response.config) {
      setStatus(response?.error ?? "Could not load configuration.");
      return;
    }

    collectorInput.value = response.config.collectorUrl;
    originsInput.value = response.config.allowedOrigins.join("\n");
    intervalInput.value = String(response.config.snapshotIntervalMs ?? 500);
    captureInputValuesInput.checked = response.config.captureInputValues ?? true;
    setStatus(response.currentOrigin ? `Current origin: ${response.currentOrigin}` : "Open an http or https page to allow its origin.");
  }

  async function save(): Promise<void> {
    const config: ObserverConfig = {
      collectorUrl: collectorInput.value.trim() || "http://127.0.0.1:4370",
      allowedOrigins: originsInput.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
      snapshotIntervalMs: clamp(Number(intervalInput.value) || 500, 250, 60000),
      captureInputValues: captureInputValuesInput.checked
    };
    const response = await sendRuntimeMessage<ConfigResponse>({ type: "observer:set-popup-config", config });
    setStatus(response?.ok ? "Configuration saved." : response?.error ?? "Could not save configuration.");
  }

  async function allowCurrentOrigin(): Promise<void> {
    const response = await sendRuntimeMessage<ConfigResponse>({ type: "observer:allow-current-origin" });
    if (response?.config) {
      collectorInput.value = response.config.collectorUrl;
      originsInput.value = response.config.allowedOrigins.join("\n");
      intervalInput.value = String(response.config.snapshotIntervalMs ?? 500);
      captureInputValuesInput.checked = response.config.captureInputValues ?? true;
    }
    setStatus(response?.ok ? "Current origin allowed." : response?.error ?? "Could not allow current origin.");
  }

  function setStatus(message: string): void {
    status.textContent = message;
  }

  function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T | undefined> {
    return new Promise((resolve) => {
      try {
        chromeApi.runtime.sendMessage(message, (response) => {
          void chromeApi.runtime.lastError;
          resolve(response as T);
        });
      } catch {
        resolve(undefined);
      }
    });
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }
})();
