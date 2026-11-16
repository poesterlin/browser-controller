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
  chrome.runtime.sendMessage({
    type: 'pair',
    endpoint: event.data.endpoint,
    code: event.data.code,
    adapterId: event.data.adapterId,
  });
});
