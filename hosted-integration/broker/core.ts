import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { success, failure, type Command, type Response, type Capability } from '../protocol/index.js';
import { QueuedSession, SessionError } from '../session.js';
import {
  bindExtension,
  makeExtensionSession,
  requestExtension,
  type ExtensionBrowserSession,
} from '../adapter/index.js';
import { EXTENSION_CAPABILITIES } from '../adapter/capabilities.js';
import { SOCKET_OPEN, type AdapterSocket } from '../adapter/types.js';
import { PairingStore, type CreatePairIntentInput, type PairIntent } from './pairing.js';
import {
  TenancyRegistry,
  type BrokerMode,
  type ControllerIdentity,
} from './tenancy.js';
import { executeSessionCommand } from './dispatch.js';

export function hashToken(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export interface BrokerCoreOptions {
  mode: BrokerMode;
  /** Advertise this endpoint in pair responses (ws:// or wss://). */
  getEndpoint: () => Promise<string | undefined>;
  loadAdapterTokens?: () => Promise<Record<string, string>>;
  saveAdapterTokens?: (tokens: Record<string, string>) => Promise<void>;
  /** Optional hosted capability allowlist (subset of extension capabilities). */
  allowedCapabilities?: readonly Capability[];
  onAdapterConnected?: (adapterId: string) => void;
  /** Extra status fields (local supervisor pid/port). */
  statusExtras?: () => Record<string, unknown>;
  /** Recovery hint when pairing is needed. */
  pairingRecoveryHint?: string;
}

export type ManagedAdapterSocket = AdapterSocket & {
  adapterId?: string;
};

/**
 * Transport-agnostic pairing, tenancy, session lifecycle, and command routing.
 * Local supervisor and a hosted platform broker both embed this core.
 */
export class BrokerCore {
  readonly mode: BrokerMode;
  readonly sessions = new Map<string, QueuedSession>();
  readonly adapters = new Map<string, ManagedAdapterSocket>();
  readonly pairing = new PairingStore();
  readonly tenancy: TenancyRegistry;
  private adapterTokens = new Map<string, string>();
  private adapterTokensReady: Promise<void>;
  private tokenWrite = Promise.resolve();
  private readonly opts: BrokerCoreOptions;

  constructor(opts: BrokerCoreOptions) {
    this.opts = opts;
    this.mode = opts.mode;
    this.tenancy = new TenancyRegistry(opts.mode);
    this.adapterTokensReady = (opts.loadAdapterTokens?.() ?? Promise.resolve({})).then(
      (credentials) => {
        this.adapterTokens = new Map(Object.entries(credentials));
      },
    );
  }

  async ready() {
    await this.adapterTokensReady;
  }

  createPairIntent(input: CreatePairIntentInput = {}): PairIntent {
    if (this.mode === 'hosted') {
      if (!input.userId || !input.sessionId)
        throw new SessionError(
          'tenancy_required',
          'hosted pairing requires userId and sessionId',
        );
      this.tenancy.assertCanBindPair(
        { userId: input.userId, sessionId: input.sessionId },
        input,
      );
    }
    return this.pairing.create(input);
  }

  /**
   * Authenticate an extension hello. Returns issued adapterToken on fresh pair.
   * Throws / returns null-style by closing responsibility left to transport.
   */
  async authenticateExtension(hello: {
    token?: string;
    adapterId?: string;
    adapterToken?: string;
  }): Promise<{ adapterId: string; adapterToken?: string; pair?: PairIntent }> {
    await this.adapterTokensReady;
    const stored = hello.adapterId ? this.adapterTokens.get(hello.adapterId) : undefined;
    if (hello.adapterToken && stored === hashToken(hello.adapterToken) && hello.adapterId)
      return { adapterId: hello.adapterId };

    const pair = this.pairing.consume(hello.token ?? '', hello.adapterId ?? '');
    if (!pair) throw new SessionError('authentication_failed', 'invalid or expired pairing');

    const issued = randomBytes(32).toString('hex');
    this.adapterTokens.set(pair.adapterId, hashToken(issued));
    if (this.opts.saveAdapterTokens) {
      this.tokenWrite = this.tokenWrite.then(() =>
        this.opts.saveAdapterTokens!(Object.fromEntries(this.adapterTokens)),
      );
      await this.tokenWrite;
    }
    if (pair.userId && pair.sessionId)
      this.pendingPairTenancy.set(pair.adapterId, {
        userId: pair.userId,
        sessionId: pair.sessionId,
      });
    return { adapterId: pair.adapterId, adapterToken: issued, pair };
  }

  attachAdapter(adapterId: string, socket: ManagedAdapterSocket) {
    socket.adapterId = adapterId;
    this.adapters.set(adapterId, socket);
    this.opts.onAdapterConnected?.(adapterId);
  }

  detachAdapter(adapterId: string, socket: ManagedAdapterSocket) {
    if (this.adapters.get(adapterId) === socket) this.adapters.delete(adapterId);
    for (const session of this.sessions.values()) {
      const ref = (session.adapter as ExtensionBrowserSession).ref;
      if (ref?.current === socket) {
        ref.current = null;
        session.disconnect();
      }
    }
  }

  async reconnectAdapterSessions(adapterId: string, socket: ManagedAdapterSocket) {
    for (const session of this.sessions.values()) {
      const ref = (session.adapter as ExtensionBrowserSession).ref;
      if (ref?.adapterId === adapterId && ref.current !== socket) {
        ref.current = socket;
        ref.attach(socket);
        try {
          await bindExtension(socket, session.id);
          session.reconnect();
        } catch {
          ref.current = null;
          session.disconnect();
        }
      }
    }
  }

  private async connectedAdapter(adapterId?: string, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      if (adapterId) {
        const socket = this.adapters.get(adapterId);
        if (socket?.readyState === SOCKET_OPEN) return [adapterId, socket] as const;
      } else {
        const available = [...this.adapters.entries()].find(
          ([, s]) => s.readyState === SOCKET_OPEN,
        );
        if (available) return available;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return undefined;
  }

  async startSession(
    adapter?: string,
    name?: string,
    identity: ControllerIdentity = {},
  ): Promise<{ session: QueuedSession; adapterId: string; existing: boolean }> {
    if (this.mode === 'hosted') {
      if (!identity.userId || !identity.sessionId)
        throw new SessionError(
          'tenancy_required',
          'hosted start requires userId and sessionId',
        );
      const existingBinding = this.tenancy.bindingForController(identity.sessionId);
      if (existingBinding) {
        const session = this.sessions.get(existingBinding.browserSessionId);
        if (session && session.state !== 'exited' && session.state !== 'removed') {
          const socket = this.adapters.get(existingBinding.adapterId);
          if (socket?.readyState === SOCKET_OPEN) {
            const ref = (session.adapter as ExtensionBrowserSession).ref;
            if (ref.current !== socket) {
              ref.current = socket;
              ref.attach(socket);
            }
            await bindExtension(socket, session.id);
            session.reconnect();
            return { session, adapterId: existingBinding.adapterId, existing: true };
          }
        }
      }
    }

    const connected = await this.connectedAdapter(adapter);
    if (!connected)
      throw new SessionError(
        'adapter_unavailable',
        adapter
          ? `extension did not reconnect within 10 seconds: ${adapter}`
          : this.opts.pairingRecoveryHint ??
              'no extension connected within 10 seconds; run browserctl extension pair',
      );
    const [adapterId, socket] = connected;

    let existing = [...this.sessions.values()].find(
      (candidate) =>
        (candidate.adapter as ExtensionBrowserSession).ref?.adapterId === adapterId &&
        candidate.state !== 'exited' &&
        candidate.state !== 'removed',
    );

    if (this.mode === 'hosted' && existing) {
      const binding = this.tenancy.bindingForBrowserSession(existing.id);
      if (
        binding &&
        (binding.userId !== identity.userId ||
          binding.controllerSessionId !== identity.sessionId)
      ) {
        throw new SessionError(
          'forbidden',
          'adapter is already bound to a different controller session',
        );
      }
    }

    if (existing) {
      const ref = (existing.adapter as ExtensionBrowserSession).ref;
      if (ref.current !== socket) {
        ref.current = socket;
        ref.attach(socket);
      }
      await bindExtension(socket, existing.id);
      existing.reconnect();
      return { session: existing, adapterId, existing: true };
    }

    for (const [sessionId, session] of this.sessions)
      if (session.state === 'exited' || session.state === 'removed') {
        this.tenancy.unregisterBrowserSession(sessionId);
        this.sessions.delete(sessionId);
      }

    const sessionId = randomUUID();
    await bindExtension(socket, sessionId);
    const browserSession = makeExtensionSession(socket, sessionId);
    existing = new QueuedSession(sessionId, name, browserSession);
    (existing.adapter as ExtensionBrowserSession).ref.adapterId = adapterId;
    this.sessions.set(sessionId, existing);

    const pending = this.takePendingPairTenancy(adapterId);
    if (this.mode === 'hosted') {
      const userId = pending?.userId ?? identity.userId;
      const controllerSessionId = pending?.sessionId ?? identity.sessionId;
      if (
        identity.userId &&
        pending?.userId &&
        (pending.userId !== identity.userId || pending.sessionId !== identity.sessionId)
      )
        throw new SessionError('forbidden', 'paired adapter belongs to another session');
      this.tenancy.register({
        browserSessionId: sessionId,
        adapterId,
        userId,
        controllerSessionId,
      });
    } else {
      this.tenancy.register({
        browserSessionId: sessionId,
        adapterId,
      });
    }

    existing.start();
    return { session: existing, adapterId, existing: false };
  }

  private pendingPairTenancy = new Map<string, { userId: string; sessionId: string }>();

  takePendingPairTenancy(adapterId: string) {
    const v = this.pendingPairTenancy.get(adapterId);
    this.pendingPairTenancy.delete(adapterId);
    return v;
  }

  private capabilities(): Capability[] {
    if (this.opts.allowedCapabilities)
      return EXTENSION_CAPABILITIES.filter((c) =>
        this.opts.allowedCapabilities!.includes(c),
      ) as Capability[];
    return [...EXTENSION_CAPABILITIES];
  }

  async dispatch(
    id: string,
    c: Command,
    identity: ControllerIdentity = {},
  ): Promise<Response> {
    try {
      if (c.type === 'list') {
        const sessions = [...this.sessions.values()].filter((s) => {
          if (this.mode !== 'hosted') return true;
          const binding = this.tenancy.bindingForBrowserSession(s.id);
          return (
            binding?.userId === identity.userId &&
            binding?.controllerSessionId === identity.sessionId
          );
        });
        return success(
          id,
          sessions.map((s) => ({ id: s.id, name: s.name, state: s.state })),
        );
      }
      if (c.type === 'status') {
        await this.adapterTokensReady;
        const adapterIds = new Set([...this.adapterTokens.keys(), ...this.adapters.keys()]);
        const extensions = await Promise.all(
          [...adapterIds].map(async (adapterId) => {
            if (this.mode === 'hosted') {
              const binding = this.tenancy.bindingForAdapter(adapterId);
              const pending = this.pendingPairTenancy.get(adapterId);
              const ownerUser = binding?.userId ?? pending?.userId;
              if (identity.userId && ownerUser && ownerUser !== identity.userId)
                return null;
            }
            const socket = this.adapters.get(adapterId);
            if (!socket || socket.readyState !== SOCKET_OPEN)
              return { id: adapterId, state: 'disconnected' };
            try {
              const status = (await requestExtension(socket, 'status', {}, 1_500)) as object;
              return {
                id: adapterId,
                state: 'connected',
                ...status,
              };
            } catch (error) {
              return { id: adapterId, state: 'connected', error: (error as Error).message };
            }
          }),
        );
        const visible = extensions.filter(Boolean) as Array<Record<string, unknown>>;
        const needsPairing =
          visible.length === 0 ||
          !visible.some(
            (extension) =>
              extension.state === 'connected' &&
              'tabAvailable' in extension &&
              extension.tabAvailable,
          );
        const sessions = [...this.sessions.values()]
          .filter((session) => {
            if (this.mode !== 'hosted') return true;
            const binding = this.tenancy.bindingForBrowserSession(session.id);
            return (
              binding?.userId === identity.userId &&
              binding?.controllerSessionId === identity.sessionId
            );
          })
          .map((session) => ({
            id: session.id,
            name: session.name ?? null,
            state: session.state,
            expiresAt: new Date(session.deadlineAt).toISOString(),
          }));
        return success(id, {
          ...(this.opts.statusExtras?.() ?? {}),
          mode: this.mode,
          extensions: visible,
          sessions,
          recovery: needsPairing
            ? (this.opts.pairingRecoveryHint ?? 'run browserctl extension pair')
            : null,
        });
      }
      if (c.type === 'extension_pair') {
        const intent = this.createPairIntent(
          this.mode === 'hosted'
            ? { userId: identity.userId, sessionId: identity.sessionId }
            : {},
        );
        const endpoint = await this.opts.getEndpoint();
        return success(id, {
          code: intent.code,
          adapterId: intent.adapterId,
          endpoint,
          expiresIn: 300,
          ...(intent.userId ? { userId: intent.userId } : {}),
          ...(intent.sessionId ? { sessionId: intent.sessionId } : {}),
        });
      }
      if (c.type === 'start') {
        let adapter = c.adapter;
        if (this.mode === 'hosted' && identity.sessionId) {
          // Prefer adapter that was just paired for this controller session.
          for (const [adapterId, pending] of this.pendingPairTenancy) {
            if (pending.sessionId === identity.sessionId) {
              adapter = adapterId;
              break;
            }
          }
        }
        const { session, adapterId, existing } = await this.startSession(
          adapter,
          c.name,
          identity,
        );
        return success(id, {
          id: session.id,
          name: session.name,
          capabilities: this.capabilities(),
          adapter: adapterId,
          existing,
        });
      }

      if (!('session' in c))
        return failure(id, 'invalid_command', 'unknown command');

      const access = this.tenancy.authorizeSessionAccess(identity, c.session);
      if (!access.ok) return failure(id, access.code, access.message);

      let s =
        access.browserSessionId === 'last'
          ? [...this.sessions.values()].at(-1)
          : this.sessions.get(access.browserSessionId);

      if (this.mode === 'local' && c.session === 'last' && (!s || s.state !== 'running')) {
        const adapterId = s
          ? (s.adapter as ExtensionBrowserSession).ref?.adapterId
          : undefined;
        s = (await this.startSession(adapterId, undefined, identity)).session;
      }
      if (!s) return failure(id, 'session_not_found', 'session not found');

      if (c.type === 'close') {
        await s.close(c.reason ?? 'closed');
        this.tenancy.unregisterBrowserSession(s.id);
        this.sessions.delete(s.id);
        return success(id, { action: 'closed', session: s.id });
      }

      const result = await executeSessionCommand(s, c);
      return success(id, result);
    } catch (e) {
      const x = e as SessionError;
      return failure(id, x.code ?? 'adapter_error', x.message ?? 'adapter error', x.details);
    }
  }

  async closeAll(reason = 'broker shutdown') {
    for (const s of this.sessions.values()) await s.close(reason);
    this.sessions.clear();
    this.tenancy.clear();
    this.pairing.clear();
    this.pendingPairTenancy.clear();
    for (const socket of this.adapters.values()) socket.close?.();
    this.adapters.clear();
  }
}
