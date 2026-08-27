(() => {
  type RuntimeSender = {
    url?: string;
    tab?: { id?: number; url?: string };
  };

  type SendResponse = (response?: unknown) => void;

  type ChromeLike = {
    runtime: {
      lastError?: { message?: string };
      onMessage: {
        addListener: (listener: (message: ObserverMessage, sender: RuntimeSender, sendResponse: SendResponse) => boolean | void) => void;
      };
    };
    storage: {
      local: {
        get: (keys: string[], callback: (items: Record<string, unknown>) => void) => void;
        set: (items: Record<string, unknown>, callback?: () => void) => void;
      };
    };
    tabs: {
      query: (queryInfo: Record<string, unknown>, callback: (tabs: Array<{ id?: number; url?: string }>) => void) => void;
    };
  };

  type ObserverConfig = {
    collectorUrl: string;
    allowedOrigins: string[];
    snapshotIntervalMs: number;
    captureInputValues: boolean;
  };

  type ObserverMessage = {
    type: string;
    url?: string;
    payload?: unknown;
    config?: ObserverConfig;
  };

  const chromeApi = (globalThis as unknown as { chrome: ChromeLike }).chrome;
  const DEFAULT_CONFIG: ObserverConfig = {
    collectorUrl: "http://127.0.0.1:4370",
    allowedOrigins: ["http://localhost:*", "http://127.0.0.1:*"],
    snapshotIntervalMs: 500,
    captureInputValues: true
  };

  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message, sender)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    return true;
  });

  async function handleMessage(message: ObserverMessage, sender: RuntimeSender): Promise<unknown> {
    if (message.type === "observer:get-config") {
      const config = await getConfig();
      const pageUrl = message.url ?? sender.url ?? sender.tab?.url ?? "";
      return {
        ok: true,
        enabled: isUrlAllowed(pageUrl, config.allowedOrigins),
        config
      };
    }

    if (message.type === "observer:get-popup-config") {
      return { ok: true, config: await getConfig(), currentOrigin: await getCurrentOrigin() };
    }

    if (message.type === "observer:set-popup-config") {
      await setConfig(message.config ?? DEFAULT_CONFIG);
      return { ok: true, config: await getConfig() };
    }

    if (message.type === "observer:allow-current-origin") {
      const config = await getConfig();
      const origin = await getCurrentOrigin();
      if (origin && !config.allowedOrigins.includes(origin)) {
        config.allowedOrigins.push(origin);
        await setConfig(config);
      }
      return { ok: true, config };
    }

    if (message.type === "observer:snapshot") {
      const config = await getConfig();
      await postToCollector(config.collectorUrl, "/api/snapshot", message.payload);
      return { ok: true };
    }

    if (message.type === "observer:event") {
      const config = await getConfig();
      await postToCollector(config.collectorUrl, "/api/event", message.payload);
      return { ok: true };
    }

    return { ok: false, error: `Unknown message type: ${message.type}` };
  }

  function getConfig(): Promise<ObserverConfig> {
    return new Promise((resolve) => {
      chromeApi.storage.local.get(["collectorUrl", "allowedOrigins", "snapshotIntervalMs", "captureInputValues"], (items) => {
        resolve({
          collectorUrl: typeof items.collectorUrl === "string" ? items.collectorUrl : DEFAULT_CONFIG.collectorUrl,
          allowedOrigins: Array.isArray(items.allowedOrigins) ? items.allowedOrigins.filter((item): item is string => typeof item === "string") : DEFAULT_CONFIG.allowedOrigins,
          snapshotIntervalMs: typeof items.snapshotIntervalMs === "number" ? clamp(items.snapshotIntervalMs, 250, 60000) : DEFAULT_CONFIG.snapshotIntervalMs,
          captureInputValues: typeof items.captureInputValues === "boolean" ? items.captureInputValues : DEFAULT_CONFIG.captureInputValues
        });
      });
    });
  }

  function setConfig(config: ObserverConfig): Promise<void> {
    return new Promise((resolve) => {
      chromeApi.storage.local.set(
        {
          collectorUrl: config.collectorUrl || DEFAULT_CONFIG.collectorUrl,
          allowedOrigins: config.allowedOrigins.filter(Boolean),
          snapshotIntervalMs: clamp(config.snapshotIntervalMs ?? DEFAULT_CONFIG.snapshotIntervalMs, 250, 60000),
          captureInputValues: config.captureInputValues ?? DEFAULT_CONFIG.captureInputValues
        },
        resolve
      );
    });
  }

  function getCurrentOrigin(): Promise<string | undefined> {
    return new Promise((resolve) => {
      chromeApi.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const url = tabs[0]?.url;
        if (!url) {
          resolve(undefined);
          return;
        }

        try {
          const parsed = new URL(url);
          if (parsed.protocol === "http:" || parsed.protocol === "https:") {
            resolve(parsed.origin);
            return;
          }
        } catch {
          // Ignore non-standard browser URLs.
        }
        resolve(undefined);
      });
    });
  }

  function isUrlAllowed(url: string, patterns: string[]): boolean {
    if (!url) return false;
    try {
      const origin = new URL(url).origin;
      return patterns.some((pattern) => matchesOriginPattern(origin, pattern));
    } catch {
      return false;
    }
  }

  function matchesOriginPattern(origin: string, pattern: string): boolean {
    if (pattern === "*") return true;
    if (pattern.endsWith("*")) return origin.startsWith(pattern.slice(0, -1));
    return origin === pattern;
  }

  async function postToCollector(collectorUrl: string, pathname: string, payload: unknown): Promise<void> {
    const base = collectorUrl.replace(/\/+$/, "");
    const response = await fetch(`${base}${pathname}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`Collector returned HTTP ${response.status}`);
    }
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }
})();
