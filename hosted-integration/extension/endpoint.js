/**
 * Shared endpoint / pair-origin checks for the Chromium extension.
 * Keep in sync with src/extension-endpoint.ts (built into dist/extension/).
 */

export function isAllowedEndpoint(endpoint) {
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

export function pairPageOriginForEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    if (url.protocol === 'ws:') {
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
      return `http://${url.host}`;
    }
    if (url.protocol === 'wss:') return `https://${url.host}`;
    return null;
  } catch {
    return null;
  }
}

export function isAllowedPairPostMessage(endpoint, pageOrigin) {
  if (!isAllowedEndpoint(endpoint)) return false;
  try {
    const page = new URL(pageOrigin);
    const expected = pairPageOriginForEndpoint(endpoint);
    if (!expected) return false;
    const want = new URL(expected);
    if (want.protocol === 'http:')
      return (
        page.protocol === 'http:' &&
        (page.hostname === '127.0.0.1' || page.hostname === 'localhost')
      );
    return page.origin === want.origin;
  } catch {
    return false;
  }
}

export function isLocalEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === 'ws:' &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}
