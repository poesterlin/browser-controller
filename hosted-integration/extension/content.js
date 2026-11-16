function isAllowedEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    if (url.protocol === 'ws:')
      return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.protocol === 'wss:') return url.hostname.length > 0 && url.hostname !== '0.0.0.0';
    return false;
  } catch {
    return false;
  }
}

function isAllowedPairPostMessage(endpoint, pageOrigin) {
  if (!isAllowedEndpoint(endpoint)) return false;
  try {
    const page = new URL(pageOrigin);
    const ws = new URL(endpoint);
    if (ws.protocol === 'ws:')
      return (
        page.protocol === 'http:' &&
        (page.hostname === '127.0.0.1' || page.hostname === 'localhost')
      );
    if (ws.protocol === 'wss:')
      return page.origin === `https://${ws.host}`;
    return false;
  } catch {
    return false;
  }
}

/** Advertise presence to pages that probe for the extension. */
try {
  document.documentElement.dataset.browserController = '1';
} catch {
  /* ignore */
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || typeof event.data !== 'object') return;

  if (event.data.type === 'browser-controller-ping') {
    window.postMessage(
      {
        type: 'browser-controller-pong',
        id: event.data.id,
        version: chrome.runtime?.getManifest?.()?.version,
      },
      window.location.origin,
    );
    return;
  }

  if (event.data.type !== 'browser-controller-pair') return;
  const endpoint = event.data.endpoint;
  const code = event.data.code;
  const adapterId = event.data.adapterId;
  if (!endpoint || !code || !adapterId) return;
  if (!isAllowedPairPostMessage(endpoint, location.origin)) return;
  chrome.runtime.sendMessage({
    type: 'pair',
    endpoint,
    code,
    adapterId,
  });
});
