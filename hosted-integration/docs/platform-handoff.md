# Platform handoff checklist

Copy `hosted-integration/` into the agent platform, then complete the items below.

## Included in this package

- [x] Protocol types, validation, MCP tool name map (`protocol/`)
- [x] Session queue / idle TTL (`session.ts`)
- [x] Adapter request helpers (`adapter/`)
- [x] Broker-core: pairing, tenancy, command routing (`broker/`)
- [x] Extension dual-mode overlays (`extension/`)
- [x] Integration contract (`docs/integration-contract.md`)
- [x] Isolation contract tests (`broker/*.test.ts`)

## Your platform must implement

### Proxy (mirror your OpenCode proxy)

- [ ] Route `GET /browser/pair` → hosted pair HTML (origin-safe `postMessage`)
- [ ] Route `WSS /browser/v1/extension` → broker
- [ ] Terminate TLS; inject authenticated `userId` (and optional `orgId`)
- [ ] Do **not** expose the internal controller/MCP port publicly

### Broker service

- [ ] Embed `BrokerCore({ mode: 'hosted', … })` from this package
- [ ] Durable hashed adapter-token store
- [ ] Wire extension WebSocket frames to `authenticateExtension` / `attachAdapter` / `dispatch`
- [ ] Mint/validate `HostedControllerClaims` for MCP callers

### MCP in each OpenCode session

- [ ] One MCP server (or transport) per isolated project session
- [ ] Hold `{ userId, projectId, sessionId }` — never accept foreign session ids from the model
- [ ] Implement tools from `MCP_BROWSER_TOOLS`
- [ ] Write artifacts into the session workspace
- [ ] Call `browser_pair` and show the URL to the user; do not auto-open tabs from the server

### Policy / ops

- [ ] Org/project capability allowlists
- [ ] Rate limits and artifact quotas
- [ ] Audit log sink
- [ ] Session teardown unbinds when the OpenCode session ends

### Extension

- [ ] Build extension from the original browser-controller repo
- [ ] Apply overlays in `extension/` (see `extension/README.md`)
- [ ] Distribute to users (unpacked or store)

## Smoke test

1. User A session 1 pairs tab T1 → navigate works.
2. User A session 2 cannot drive T1 (`forbidden` / unbound).
3. User B cannot see or command User A adapters.
4. Local `browserctl` in the original repo still works unchanged.
