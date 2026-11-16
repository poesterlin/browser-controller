import { isAllowedEndpoint, isLocalEndpoint } from './endpoint.js';

const field = document.querySelector('#pairing');
const brokerField = document.querySelector('#broker');
const out = document.querySelector('#result');

chrome.storage.local.get(['pairingInfo', 'brokerEndpoint']).then((v) => {
  field.value = v.pairingInfo ?? '';
  brokerField.value = v.brokerEndpoint ?? '';
});

document.querySelector('#save-broker').addEventListener('click', async () => {
  const text = brokerField.value.trim();
  try {
    if (text && !isAllowedEndpoint(text))
      throw new Error('Broker URL must be ws://127.0.0.1 (local) or wss://… (hosted)');
    if (text) await chrome.storage.local.set({ brokerEndpoint: text });
    else await chrome.storage.local.remove(['brokerEndpoint']);
    out.textContent = text
      ? ` Saved hosted broker (${isLocalEndpoint(text) ? 'local' : 'hosted'}).`
      : ' Cleared broker URL; local pairing remains the default.';
  } catch (e) {
    out.textContent = ' ' + e.message;
  }
});

document.querySelector('#pair').addEventListener('click', async () => {
  const text = field.value.trim();
  try {
    const url = new URL(text);
    if (url.protocol !== 'browser-controller:' || url.hostname !== 'pair')
      throw new Error('invalid pairing string');
    const values = {
      endpoint: url.searchParams.get('endpoint'),
      pairingCode: url.searchParams.get('code'),
      adapterId: url.searchParams.get('adapter'),
    };
    if (Object.values(values).some((v) => !v)) throw new Error('pairing string is incomplete');
    if (!isAllowedEndpoint(values.endpoint))
      throw new Error('endpoint must be ws://127.0.0.1 or wss://…');
    const tab = await chrome.tabs.getCurrent();
    if (!Number.isInteger(tab?.id))
      throw new Error('Open this options page in a browser tab, or use the CLI pairing page');
    await chrome.storage.local.set({
      ...values,
      pairingInfo: text,
      controlTabId: tab.id,
      mode: isLocalEndpoint(values.endpoint) ? 'local' : 'hosted',
    });
    out.textContent = ' Paired. This tab is now the browser-control tab; connecting…';
  } catch (e) {
    out.textContent = ' ' + e.message;
  }
});
