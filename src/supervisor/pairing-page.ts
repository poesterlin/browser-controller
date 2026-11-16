/**
 * The one-time loopback page that hands the pairing code to the extension.
 * The extension's content script listens for `browser-controller-pair` and
 * answers `browser-controller-ping` with a pong, which lets this page tell the
 * user when the extension is missing instead of waiting forever.
 */
export function pairingPageHtml(port: number): string {
  const endpoint = JSON.stringify(`ws://127.0.0.1:${port}`);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Browser Controller pairing</title>
<style>
  :root { color-scheme: light dark; --bg:#f5f6f8; --card:#fff; --fg:#1b1f24; --muted:#5b6470; --line:#e3e6ea; --accent:#2563eb; --ok:#16a34a; --warn:#d97706; --bad:#dc2626; }
  @media (prefers-color-scheme: dark) { :root { --bg:#14161a; --card:#1d2026; --fg:#e8eaed; --muted:#9aa3ad; --line:#2c313a; --accent:#6ea0ff; --ok:#4ade80; --warn:#fbbf24; --bad:#f87171; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; }
  main { width:min(480px, calc(100vw - 32px)); background:var(--card); border:1px solid var(--line); border-radius:14px; padding:28px; box-shadow:0 8px 30px rgba(0,0,0,.08); }
  h1 { margin:0 0 4px; font-size:20px; }
  .sub { margin:0 0 20px; color:var(--muted); font-size:13px; }
  .status { display:flex; gap:12px; align-items:flex-start; padding:14px; border:1px solid var(--line); border-radius:10px; }
  .icon { flex:none; width:22px; height:22px; border-radius:50%; display:grid; place-items:center; color:#fff; font-size:13px; font-weight:700; }
  .spin { border:3px solid var(--line); border-top-color:var(--accent); background:none; animation:spin .8s linear infinite; }
  @keyframes spin { to { transform:rotate(360deg); } }
  [data-state] .when { display:none; }
  [data-state=missing] .when-missing { display:block; }
  [data-state=checking] .when-checking, [data-state=sent] .when-sent, [data-state=paired] .when-paired, [data-state=invalid] .when-invalid { display:flex; }
  [data-state=paired] details { display:none; }
  .status .title { font-weight:600; }
  .status .detail { color:var(--muted); font-size:13px; margin-top:2px; }
  .ok { background:var(--ok); } .warn { background:var(--warn); } .bad { background:var(--bad); }
  ol { margin:16px 0 0; padding-left:20px; color:var(--muted); font-size:13px; }
  li { margin:4px 0; }
  code, textarea { font:12px ui-monospace,SFMono-Regular,Menlo,monospace; }
  code { background:var(--bg); border:1px solid var(--line); border-radius:5px; padding:1px 5px; color:var(--fg); }
  details { margin-top:16px; font-size:13px; color:var(--muted); }
  summary { cursor:pointer; }
  textarea { width:100%; height:84px; margin-top:8px; padding:8px; resize:none; color:var(--fg); background:var(--bg); border:1px solid var(--line); border-radius:8px; }
  .actions { display:flex; gap:8px; margin-top:10px; }
  button { font:inherit; font-size:13px; padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
</style>
<body data-state="checking">
<main>
  <h1>Browser Controller</h1>
  <p class="sub">One-time pairing for this browser. Everything stays on this machine (127.0.0.1).</p>

  <div class="status when when-checking">
    <div class="icon spin"></div>
    <div><div class="title">Looking for the extension&hellip;</div></div>
  </div>

  <div class="status when when-sent">
    <div class="icon ok">&#10003;</div>
    <div>
      <div class="title">Extension found <span id="version"></span></div>
      <div class="detail">Pairing request sent. This tab is now the control tab, so keep it open. Go back to your terminal; the command continues on its own.</div>
    </div>
  </div>

  <div class="status when when-paired">
    <div class="icon ok">&#10003;</div>
    <div>
      <div class="title">Paired</div>
      <div class="detail">This tab is now the browser-control tab. <code>browserctl</code> will drive it, for example by navigating it to a URL. Leave it open &mdash; closing it ends the session.</div>
    </div>
  </div>

  <div class="when when-missing">
    <div class="status">
      <div class="icon warn">!</div>
      <div>
        <div class="title">Extension not detected</div>
        <div class="detail">If you have an older build it may still have paired &mdash; check your terminal. Otherwise:</div>
      </div>
    </div>
    <ol>
      <li>Open <code>chrome://extensions</code> and make sure <b>Browser Controller</b> is installed and enabled.</li>
      <li>Under its details, allow site access on <code>127.0.0.1</code> (or &ldquo;On all sites&rdquo;).</li>
      <li>Reload the extension, then press Retry.</li>
    </ol>
    <div class="actions"><button class="primary" id="retry">Retry</button></div>
  </div>

  <div class="status when when-invalid">
    <div class="icon bad">&times;</div>
    <div>
      <div class="title">This link is missing its pairing code</div>
      <div class="detail">Run <code>browserctl extension pair</code> again to get a fresh one.</div>
    </div>
  </div>

  <details>
    <summary>Manual pairing</summary>
    <p>Paste this into the extension popup if automatic pairing does not work.</p>
    <textarea id="manual" readonly></textarea>
    <div class="actions"><button id="copy">Copy</button></div>
  </details>
</main>
<script>
(function () {
  var params = new URLSearchParams(location.search);
  var code = params.get('code');
  var adapter = params.get('adapter');
  var pair = { type: 'browser-controller-pair', endpoint: ${endpoint}, code: code, adapterId: adapter };
  var pingId = 'p' + Math.random().toString(36).slice(2);
  var $ = function (id) { return document.getElementById(id); };
  var show = function (name) { document.body.dataset.state = name; };

  $('manual').value = 'browser-controller://pair?' + new URLSearchParams({ endpoint: pair.endpoint, code: code || '', adapter: adapter || '' });
  $('copy').onclick = function () {
    navigator.clipboard.writeText($('manual').value).then(function () { $('copy').textContent = 'Copied'; });
  };

  if (!code || !adapter) { show('invalid'); return; }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== window || !data) return;
    if (data.type === 'browser-controller-paired') { show('paired'); return; }
    if (data.type !== 'browser-controller-pong' || data.id !== pingId) return;
    $('version').textContent = data.version ? '(v' + data.version + ')' : '';
    if (document.body.dataset.state !== 'paired') show('sent');
  });

  function check() {
    show('checking');
    // Older extensions have no ping but still understand the pair message.
    window.postMessage(pair, '*');
    window.postMessage({ type: 'browser-controller-ping', id: pingId }, '*');
    setTimeout(function () { if (document.body.dataset.state === 'checking') show('missing'); }, 1500);
  }
  $('retry').onclick = check;
  check();
})();
</script>
</html>
`;
}
