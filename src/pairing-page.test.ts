import { describe, expect, test } from 'bun:test';
import { pairingPageHtml } from './supervisor/pairing-page.js';

describe('pairing page', () => {
  const html = pairingPageHtml(47921);

  test('embeds the endpoint and speaks the extension protocol', () => {
    expect(html).toContain('"ws://127.0.0.1:47921"');
    expect(html).toContain('browser-controller-pair');
    expect(html).toContain('browser-controller-ping');
    expect(html).toContain('browser-controller-pong');
    expect(html).toContain('browser-controller-paired');
  });

  test('covers checking, found, missing and invalid-link states', () => {
    for (const state of ['checking', 'sent', 'paired', 'missing', 'invalid']) expect(html).toContain(`data-state=${state}`);
  });

  test('never injects query parameters as markup', () => {
    expect(html).not.toContain('innerHTML');
  });
});
