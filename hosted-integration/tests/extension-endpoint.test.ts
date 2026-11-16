import { describe, expect, test } from 'bun:test';
import {
  isAllowedEndpoint,
  isAllowedPairPostMessage,
  isLocalEndpoint,
  pairPageOriginForEndpoint,
} from '../extension-endpoint.js';

describe('extension endpoint dual-mode', () => {
  test('allows loopback ws and remote wss only', () => {
    expect(isAllowedEndpoint('ws://127.0.0.1:47921')).toBe(true);
    expect(isAllowedEndpoint('ws://localhost:47921')).toBe(true);
    expect(isAllowedEndpoint('wss://proxy.example.com/browser/v1/extension')).toBe(true);
    expect(isAllowedEndpoint('ws://evil.example.com/x')).toBe(false);
    expect(isAllowedEndpoint('wss://')).toBe(false);
    expect(isAllowedEndpoint('http://127.0.0.1/pair')).toBe(false);
  });

  test('derives pair-page origins and enforces them', () => {
    expect(pairPageOriginForEndpoint('ws://127.0.0.1:47921')).toBe('http://127.0.0.1:47921');
    expect(pairPageOriginForEndpoint('wss://proxy.example.com/browser/v1/extension')).toBe(
      'https://proxy.example.com',
    );
    expect(
      isAllowedPairPostMessage('ws://127.0.0.1:47921', 'http://127.0.0.1:47921'),
    ).toBe(true);
    expect(
      isAllowedPairPostMessage(
        'wss://proxy.example.com/browser/v1/extension',
        'https://proxy.example.com',
      ),
    ).toBe(true);
    expect(
      isAllowedPairPostMessage(
        'wss://proxy.example.com/browser/v1/extension',
        'https://evil.example.com',
      ),
    ).toBe(false);
    expect(isLocalEndpoint('ws://127.0.0.1:1')).toBe(true);
    expect(isLocalEndpoint('wss://proxy.example.com/x')).toBe(false);
  });
});
