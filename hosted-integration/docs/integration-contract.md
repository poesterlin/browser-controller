# Integration contract — hosted browser broker

Handoff surface for an agent platform that embeds `BrokerCore` from this package
and reuses the Chromium extension (with `extension/` overlays).

## Roles

| Role | Where it runs | Auth |
|------|---------------|------|
| Extension (adapter) | User's Chromium | One-time pair code, then hashed `adapterToken` |
| Controller | Platform MCP (per OpenCode session) | Session-scoped claims |
| Broker | Platform service | Trusts proxy identity + controller claims |

## Public endpoints (via your proxy)

### Extension WebSocket

`wss://<proxy>/browser/v1/extension`

First message must be a protocol envelope hello:

```json
{
  "version": 1,
  "id": "extension-hello",
  "kind": "hello",
  "role": "extension",
  "token": "<pair-code-or-omit>",
  "adapterId": "<uuid>",
  "adapterToken": "<optional-reconnect-secret>"
}
```

Success reply includes `{ authenticated, adapterId, adapterToken? }`.
Persist `adapterToken` in extension storage (never in the pair page).

Subsequent adapter messages:

- `{ kind: "bind", id, session }`
- `{ kind: "status", id }`
- `{ kind: "command", id, session, type, ... }`
- `{ kind: "ping", id }`
- Replies: `{ reply, ok, result? }` / `{ reply, ok: false, error }` / artifact chunks

### Pair page

`https://<proxy>/browser/pair?code=…&adapter=…`

The page must `postMessage` to itself with:

```js
{
  type: 'browser-controller-pair',
  endpoint: 'wss://<proxy>/browser/v1/extension',
  code: '<code>',
  adapterId: '<adapter>'
}
```

Prefer `postMessage(data, window.location.origin)`. The extension content script
accepts this only when `location.origin` matches the `https` origin derived from
the `wss` endpoint.

Also return:

`browser-controller://pair?endpoint=<wss>&code=<code>&adapter=<adapter>`

## Internal controller channel

Not exposed on the public proxy. Per-session MCP calls:

```ts
import { BrokerCore } from '../broker/index.js';
core.dispatch(id, command, { userId, sessionId });
```

Claims type: `HostedControllerClaims` in `protocol/hosted.ts`.

**Hard rules**

- Hosted mode rejects `session: "last"`.
- Pair intents require `{ userId, sessionId }`.
- Commands from session S only reach an adapter bound to S.
- One control tab (adapter binding) per controller session.

## MCP tool surface

Import `MCP_BROWSER_TOOLS` / `MCP_TOOL_TO_COMMAND` from `protocol/hosted.ts`.
Tools never take a foreign `sessionId` — the MCP process is already scoped.

| MCP tool | Protocol command |
|----------|------------------|
| `browser_status` | `status` |
| `browser_pair` | `extension_pair` |
| `browser_close` | `close` |
| `browser_navigate` | `navigate` |
| … | see `MCP_TOOL_TO_COMMAND` |

## Pairing UX (one tab per session)

1. MCP `browser_pair` → `createPairIntent({ userId, sessionId })`.
2. Return pair URL + `browser-controller://pair?…` string.
3. User opens the URL in the tab to control (or pastes into the popup).
4. Extension dials `wss`, hellos with the code; broker issues `adapterToken`.
5. MCP starts a browser session; broker binds adapter ↔ controller session.
6. Further tools drive only that tab until close / idle expiry.

Never fall back to “whatever tab is active” after pairing.

## Guardrail hooks (platform fills policy)

`BrokerCore` accepts `allowedCapabilities`. Platform should also enforce:

- Explicit pair before mutations
- Rate / concurrency limits
- Artifact size quotas
- Idle TTL (QueuedSession default 5 minutes inactivity)
- Audit: `{ userId, sessionId, commandType, host?, ok, code?, ts }`

## Error codes

| Code | Meaning |
|------|---------|
| `authentication_failed` | Bad controller or pair credentials |
| `tenancy_required` | Hosted call missing userId/sessionId |
| `forbidden` | Cross-user or cross-session access |
| `session_already_bound` | Session already has a tab |
| `session_not_found` / `session_required` | Bad session key |
| `adapter_unavailable` / `control_tab_unavailable` | Need re-pair |
| `capability_unavailable` | Policy or adapter gap |
