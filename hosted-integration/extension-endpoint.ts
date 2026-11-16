/**
 * Validate a browser-controller WebSocket endpoint for local or hosted mode.
 * Local: ws://127.0.0.1 or ws://localhost
 * Hosted: wss:// only (never cleartext remote).
 */
export function isAllowedEndpoint(endpoint: string): boolean {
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

/** HTTP(S) origin expected for a pair page that advertises this WS endpoint. */
export function pairPageOriginForEndpoint(endpoint: string): string | null {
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

/**
 * Whether a window.postMessage pair payload may be accepted on this page.
 * Local loopback pair pages may use any loopback http origin; hosted pages
 * must match the https origin derived from the wss endpoint.
 */
export function isAllowedPairPostMessage(endpoint: string, pageOrigin: string): boolean {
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

export function isLocalEndpoint(endpoint: string): boolean {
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
