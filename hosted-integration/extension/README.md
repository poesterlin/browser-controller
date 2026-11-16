# Extension dual-mode overlays

Merge these into the Chromium extension from the **original** browser-controller
repo (`extension/` + `bun run extension:build`). Do not replace the whole
extension — only apply the dual-mode connection bits.

## Files in this folder

| File | Action |
|------|--------|
| `endpoint.js` (+ `.d.ts`) | **Add** new module |
| `content.dual-mode.js` | Replace `content.js` |
| `options.dual-mode.html` / `.js` | Replace `options.html` / `options.js` |
| `popup.dual-mode.html` / `.js` | Replace `popup.html` / `popup.js` |
| `BACKGROUND_PATCH.md` | Small edits to existing `background.js` |

Also add `endpoint.js` to your extension build copy list
(`scripts/build-extension.ts` in the source repo).

## Behavior

- Local: `ws://127.0.0.1` / `ws://localhost` (unchanged pairing via `browserctl`)
- Hosted: `wss://…` only; pair page origin must be `https://<same-host>`
- Options page can store an optional default broker URL

Control-tab binding rules are unchanged: the tab used at pair time is the only
tab the adapter will drive.
