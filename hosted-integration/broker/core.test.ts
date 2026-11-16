import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { BrokerCore, type ManagedAdapterSocket } from './index.js';
import { SOCKET_OPEN } from '../adapter/types.js';

class FakeSocket extends EventEmitter implements ManagedAdapterSocket {
  readyState = SOCKET_OPEN;
  adapterId?: string;
  sent: string[] = [];
  send(data: string, cb?: (error?: Error) => void) {
    this.sent.push(data);
    cb?.();
    queueMicrotask(() => this.replyIfNeeded(data));
  }
  close() {
    this.readyState = 3;
    this.emit('close');
  }
  private replyIfNeeded(data: string) {
    try {
      const msg = JSON.parse(data);
      if (msg.kind === 'bind')
        this.emit('message', JSON.stringify({ reply: msg.id, ok: true, result: { bound: true } }));
      else if (msg.kind === 'status')
        this.emit(
          'message',
          JSON.stringify({
            reply: msg.id,
            ok: true,
            result: { tabAvailable: true, url: 'https://example.com/' },
          }),
        );
      else if (msg.kind === 'command')
        this.emit(
          'message',
          JSON.stringify({
            reply: msg.id,
            ok: true,
            result: { action: 'navigated', url: msg.url },
          }),
        );
    } catch {
      /* ignore */
    }
  }
}

function hostedBroker() {
  return new BrokerCore({
    mode: 'hosted',
    getEndpoint: async () => 'wss://proxy.example.com/browser/v1/extension',
    pairingRecoveryHint: 'open the pairing URL',
  });
}

describe('broker-core hosted tenancy', () => {
  test('rejects hosted pair without identity', async () => {
    const core = hostedBroker();
    const res = await core.dispatch('1', { type: 'extension_pair' }, {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('tenancy_required');
  });

  test('binds one tab per controller session and blocks cross-session commands', async () => {
    const core = hostedBroker();
    const alice = { userId: 'user-a', sessionId: 'session-1' };
    const aliceOther = { userId: 'user-a', sessionId: 'session-2' };
    const bob = { userId: 'user-b', sessionId: 'session-9' };

    const pair = await core.dispatch('p', { type: 'extension_pair' }, alice);
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    const { code, adapterId } = pair.result as { code: string; adapterId: string };

    const auth = await core.authenticateExtension({ token: code, adapterId });
    const socket = new FakeSocket();
    core.attachAdapter(auth.adapterId, socket);

    const start = await core.dispatch('s', { type: 'start' }, alice);
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const browserSessionId = (start.result as { id: string }).id;

    const nav = await core.dispatch(
      'n',
      { type: 'navigate', session: browserSessionId, url: 'https://example.com' },
      alice,
    );
    expect(nav.ok).toBe(true);

    const crossSession = await core.dispatch(
      'x',
      { type: 'navigate', session: browserSessionId, url: 'https://evil.test' },
      aliceOther,
    );
    expect(crossSession.ok).toBe(false);
    if (!crossSession.ok) expect(crossSession.error.code).toBe('forbidden');

    const crossUser = await core.dispatch(
      'y',
      { type: 'navigate', session: browserSessionId, url: 'https://evil.test' },
      bob,
    );
    expect(crossUser.ok).toBe(false);
    if (!crossUser.ok) expect(crossUser.error.code).toBe('forbidden');

    const lastAlias = await core.dispatch(
      'z',
      { type: 'navigate', session: 'last', url: 'https://evil.test' },
      alice,
    );
    expect(lastAlias.ok).toBe(false);
    if (!lastAlias.ok) expect(lastAlias.error.code).toBe('session_required');
  });

  test('second pair for the same controller session is rejected while bound', async () => {
    const core = hostedBroker();
    const alice = { userId: 'user-a', sessionId: 'session-1' };
    const pair = await core.dispatch('p', { type: 'extension_pair' }, alice);
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    const { code, adapterId } = pair.result as { code: string; adapterId: string };
    await core.authenticateExtension({ token: code, adapterId });
    core.attachAdapter(adapterId, new FakeSocket());
    const start = await core.dispatch('s', { type: 'start' }, alice);
    expect(start.ok).toBe(true);

    const again = await core.dispatch('p2', { type: 'extension_pair' }, alice);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('session_already_bound');
  });
});

describe('broker-core local mode', () => {
  test('still supports session last and shared controllers', async () => {
    const core = new BrokerCore({
      mode: 'local',
      getEndpoint: async () => 'ws://127.0.0.1:47921',
    });
    const pair = await core.dispatch('p', { type: 'extension_pair' });
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    const { code, adapterId } = pair.result as { code: string; adapterId: string };
    await core.authenticateExtension({ token: code, adapterId });
    core.attachAdapter(adapterId, new FakeSocket());
    const start = await core.dispatch('s', { type: 'start' });
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    const nav = await core.dispatch('n', {
      type: 'navigate',
      session: 'last',
      url: 'https://example.com',
    });
    expect(nav.ok).toBe(true);
  });
});
