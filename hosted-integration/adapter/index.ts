import { randomUUID } from 'node:crypto';
import { PROTOCOL_VERSION, type Response } from '../protocol/index.js';
import type { BrowserSession } from '../session.js';
import { SessionError } from '../session.js';
import { DomSnapshotHistory } from '../dom-diff.js';
import { EXTENSION_CAPABILITIES } from './capabilities.js';
import { SOCKET_OPEN, type AdapterSocket } from './types.js';

export type ExtensionSessionRef = {
  current: AdapterSocket | null;
  adapterId: string;
  attach: (sock: AdapterSocket) => void;
};

export type ExtensionBrowserSession = BrowserSession & { ref: ExtensionSessionRef };

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object';
}

export function sendSocket(socket: AdapterSocket, value: unknown) {
  return new Promise<void>((resolve, reject) => {
    if (socket.readyState !== SOCKET_OPEN) return resolve();
    socket.send(JSON.stringify(value), (error) => (error ? reject(error) : resolve()));
  });
}

export async function sendControllerResponse(socket: AdapterSocket, response: Response) {
  if (response.ok && isObj(response.result) && Array.isArray(response.result.chunks)) {
    const { chunks, ...result } = response.result;
    for (let index = 0; index < chunks.length; index += 1)
      await sendSocket(socket, {
        version: PROTOCOL_VERSION,
        id: response.id,
        ok: true,
        event: 'artifact_chunk',
        index,
        data: chunks[index],
      });
    await sendSocket(socket, { ...response, result: { ...result, chunks: chunks.length } });
    return;
  }
  await sendSocket(socket, response);
}

export function requestExtension<T = unknown>(
  socket: AdapterSocket,
  kind: string,
  payload: object,
  timeoutMs: number,
) {
  return new Promise<T>((resolve, reject) => {
    const id = `${kind}-${randomUUID()}`;
    const finish = (error?: SessionError, result?: T) => {
      clearTimeout(timer);
      socket.off('message', onMessage);
      if (error) reject(error);
      else resolve(result!);
    };
    const onMessage = (raw: unknown) => {
      try {
        const message = JSON.parse(String(raw));
        if (message.reply !== id) return;
        if (message.ok) finish(undefined, message.result);
        else
          finish(
            new SessionError(
              message.error?.code ?? 'extension_error',
              message.error?.message ?? `extension ${kind} request failed`,
            ),
          );
      } catch {
        /* ignore malformed frames */
      }
    };
    const timer = setTimeout(
      () =>
        finish(
          new SessionError(
            'extension_timeout',
            `extension did not answer ${kind} within ${timeoutMs}ms`,
          ),
        ),
      timeoutMs,
    );
    socket.on('message', onMessage);
    socket.send(JSON.stringify({ kind, id, ...payload }));
  });
}

export function bindExtension(socket: AdapterSocket, session: string) {
  return requestExtension(socket, 'bind', { session }, 3_000);
}

export function makeExtensionSession(
  socket: AdapterSocket,
  session: string,
): ExtensionBrowserSession {
  let n = 0;
  const domHistory = new DomSnapshotHistory();
  let handler: ((raw: unknown) => void) | null = null;
  const attach = (sock: AdapterSocket) => {
    if (handler) sock.on('message', handler);
  };
  const ref: ExtensionSessionRef = { current: socket, adapterId: '', attach };
  const pending = new Map<
    number,
    {
      resolve: (v: unknown) => void;
      reject: (e: unknown) => void;
      chunks: string[];
    }
  >();
  handler = (raw: unknown) => {
    try {
      const m = JSON.parse(String(raw));
      if (m.reply && pending.has(m.reply)) {
        const p = pending.get(m.reply)!;
        if (m.event === 'artifact_chunk') {
          if (m.index !== p.chunks.length || typeof m.data !== 'string') {
            pending.delete(m.reply);
            p.reject(new SessionError('artifact_transport_error', 'invalid artifact chunk sequence'));
          } else p.chunks.push(m.data);
          return;
        }
        pending.delete(m.reply);
        if (m.ok) {
          if (typeof m.result?.chunks === 'number' && m.result.chunks !== p.chunks.length)
            p.reject(new SessionError('artifact_transport_error', 'incomplete artifact transfer'));
          else p.resolve(p.chunks.length ? { ...m.result, chunks: p.chunks } : m.result);
        } else
          p.reject(
            new SessionError(
              m.error?.code ?? 'adapter_error',
              m.error?.message ?? 'extension error',
            ),
          );
      }
    } catch {
      /* ignore */
    }
  };
  attach(socket);
  const call = (type: string, payload: object) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++n;
      pending.set(id, { resolve, reject, chunks: [] });
      const start = Date.now();
      const trySend = () => {
        if (ref.current?.readyState === SOCKET_OPEN) {
          ref.current.send(JSON.stringify({ kind: 'command', id, session, type, ...payload }));
          return;
        }
        if (Date.now() - start < 4000) return void setTimeout(trySend, 100);
        pending.delete(id);
        reject(new SessionError('adapter_disconnected', 'adapter is disconnected'));
      };
      trySend();
    });
  return {
    capabilities: () => [...EXTENSION_CAPABILITIES],
    navigate: (u, timeout) => call('navigate', { url: u, timeout }),
    screenshot: (o) => call('screenshot', o) as ReturnType<BrowserSession['screenshot']>,
    scrape: (o) => call('scrape', o) as ReturnType<BrowserSession['scrape']>,
    scrollgif: (o) => call('scrollgif', o) as ReturnType<BrowserSession['scrollgif']>,
    dom: async (o) =>
      (await domHistory.record(
        (await call('dom', o)) as Awaited<ReturnType<BrowserSession['dom']>>,
        o.diff,
        JSON.stringify({
          format: o.format ?? 'clean_html',
          locator: o.locator ?? o.selector,
          within: o.within,
          nth: o.nth,
          offset: o.offset,
          limit: o.limit,
        }),
      )) as Awaited<ReturnType<BrowserSession['dom']>>,
    click: (locator, within, nth, options) => call('click', { locator, within, nth, ...options }),
    press: (locator, key, within, nth) => call('press', { locator, key, within, nth }),
    fill: (locator, text, within, nth) => call('fill', { locator, text, within, nth }),
    type: (locator, text, options) => call('type', { locator, text, ...options }),
    select: (locator, options) => call('select', { locator, ...options }),
    scroll: (options) => call('scroll', options),
    bounds: (locator, within, nth) => call('bounds', { locator, within, nth }),
    highlight: (locator, within, nth, duration) =>
      call('highlight', { locator, within, nth, duration }),
    drag: (from, options) => call('drag', { from, ...options }),
    activate: () => call('activate', {}),
    device: (o) => call('device', o),
    wait: (options) => call('wait', options),
    evaluate: (expression) => call('evaluate', { expression }) as ReturnType<BrowserSession['evaluate']>,
    close: async (reason) => {
      await call('close', { reason });
    },
    ref,
  };
}
