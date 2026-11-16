# Hosted browser-control integration package

**Copy this entire folder into your agent platform.** It is self-contained domain
code extracted from [browser-controller](https://github.com/) so you can embed
multi-user browser control without forking the local CLI tool.

Local `browserctl` / loopback supervisor stay in the original repo and are
**not** required at runtime in hosted mode.

## Layout

```
hosted-integration/
  README.md                 ← you are here
  package.json
  tsconfig.json
  protocol/                 ← Command/Locator types, validation, MCP tool map
  session.ts                ← serial queue + idle TTL
  dom-diff.ts               ← DOM diff helper used by adapter sessions
  adapter/                  ← bind/status/command request-reply helpers
  broker/                   ← BrokerCore (pairing, tenancy, dispatch)
  extension-endpoint.ts     ← ws/wss allowlist + pair-origin checks
  extension/                ← dual-mode overlays to merge into the Chromium extension
  docs/
    integration-contract.md
    platform-handoff.md
  tests/                    ← endpoint allowlist tests
  broker/*.test.ts          ← tenancy isolation tests
```

## Quick start (platform)

1. Copy `hosted-integration/` into your platform monorepo (any path).
2. `bun install` / wire TypeScript to compile this package.
3. Embed:

```ts
import { BrokerCore } from './broker/index.js';

const core = new BrokerCore({
  mode: 'hosted',
  getEndpoint: async () => 'wss://your-proxy/browser/v1/extension',
  loadAdapterTokens: loadFromDb,
  saveAdapterTokens: saveToDb,
  pairingRecoveryHint: 'open the pairing URL from browser_pair',
});
```

4. Proxy: terminate TLS, route `/browser/v1/extension` + `/browser/pair`, inject `userId`.
5. Per OpenCode session: MCP server with claims `{ userId, sessionId }` calling
   `core.dispatch(id, command, identity)`. Use `MCP_BROWSER_TOOLS` from
   `protocol/hosted.ts`.
6. Ship the Chromium extension from the original repo, applying the overlays in
   `extension/` (see `extension/README.md`).

## Invariants

- One control tab per OpenCode / controller session
- No `session: "last"` in hosted mode
- Cross-user / cross-session command routing → `forbidden`
- Pair page origin must match the `wss://` host (see `extension-endpoint.ts`)

## Tests

From this folder (with bun):

```sh
bun test broker tests
```

## Docs

- [docs/integration-contract.md](docs/integration-contract.md) — wire protocol + MCP map
- [docs/platform-handoff.md](docs/platform-handoff.md) — checklist for platform work
