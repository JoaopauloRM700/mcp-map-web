(() => {
  type BridgeWindow = Window & {
    __mcpMapWebBridgeInstalled?: boolean;
  };

  const win = window as BridgeWindow;
  if (win.__mcpMapWebBridgeInstalled) return;
  win.__mcpMapWebBridgeInstalled = true;

  const emit = (type: string, details: Record<string, unknown> = {}) => {
    window.postMessage(
      {
        source: "mcp-map-web-page-bridge",
        event: {
          type,
          timestamp: new Date().toISOString(),
          url: window.location.href,
          details
        }
      },
      "*"
    );
  };

  const originalPushState = history.pushState;
  history.pushState = function pushState(...args) {
    const before = window.location.href;
    const result = originalPushState.apply(this, args);
    emit("history.pushState", { before, after: window.location.href });
    return result;
  };

  const originalReplaceState = history.replaceState;
  history.replaceState = function replaceState(...args) {
    const before = window.location.href;
    const result = originalReplaceState.apply(this, args);
    emit("history.replaceState", { before, after: window.location.href });
    return result;
  };

  window.addEventListener("popstate", () => emit("popstate"));
  window.addEventListener("hashchange", () => emit("hashchange"));
  window.addEventListener("beforeunload", () => emit("beforeunload"));
})();
