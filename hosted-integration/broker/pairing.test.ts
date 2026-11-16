import { describe, expect, test } from 'bun:test';
import { PairingStore } from './pairing.js';
import { TenancyRegistry } from './tenancy.js';

describe('PairingStore', () => {
  test('consumes a matching code once', () => {
    const store = new PairingStore();
    const intent = store.create({ userId: 'u', sessionId: 's' });
    expect(store.consume('nope', intent.adapterId)).toBeNull();
    expect(store.consume(intent.code, 'wrong-adapter')).toBeNull();
    expect(store.consume(intent.code, intent.adapterId)?.adapterId).toBe(intent.adapterId);
    expect(store.consume(intent.code, intent.adapterId)).toBeNull();
  });
});

describe('TenancyRegistry', () => {
  test('hosted authorize rejects foreign sessions', () => {
    const t = new TenancyRegistry('hosted');
    t.register({
      browserSessionId: 'b1',
      adapterId: 'a1',
      userId: 'u1',
      controllerSessionId: 's1',
    });
    expect(t.authorizeSessionAccess({ userId: 'u1', sessionId: 's1' }, 'b1')).toEqual({
      ok: true,
      browserSessionId: 'b1',
    });
    expect(t.authorizeSessionAccess({ userId: 'u1', sessionId: 's2' }, 'b1').ok).toBe(false);
    expect(t.authorizeSessionAccess({ userId: 'u1', sessionId: 's1' }, 'last').ok).toBe(false);
  });
});
