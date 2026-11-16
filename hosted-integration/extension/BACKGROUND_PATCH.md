# `background.js` dual-mode patch

Apply these edits to the existing extension `background.js` (module service worker).

## 1. Import

After the other imports, add:

```js
import { isAllowedEndpoint, isLocalEndpoint } from './endpoint.js';
```

## 2. Pair message handler

When handling `message.type === 'pair'`, reject bad endpoints and record mode:

```js
if (message.type === 'pair') {
  if (!isAllowedEndpoint(message.endpoint)) return;
  // …existing controlTabId assignment…
  const values = {
    endpoint: message.endpoint,
    pairingCode: message.code,
    adapterId: message.adapterId,
    pairingInfo: `browser-controller://pair?endpoint=${encodeURIComponent(message.endpoint)}&code=${encodeURIComponent(message.code)}&adapter=${encodeURIComponent(message.adapterId)}`,
    mode: isLocalEndpoint(message.endpoint) ? 'local' : 'hosted',
  };
  // …existing storage write…
}
```

## 3. `connect(values)`

Near the top of `connect`, after the credential checks:

```js
if (!isAllowedEndpoint(values.endpoint)) return;
```

No other connect changes are required: `wss://` already works with `WebSocket`
and the existing `fetch(endpoint.replace(/^ws/, 'http'))` probe.
