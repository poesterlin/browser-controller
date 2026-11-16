import { SessionError } from '../session.js';

export type BrokerMode = 'local' | 'hosted';

/** Identity of a controller (CLI or MCP session). */
export interface ControllerIdentity {
  userId?: string;
  /** OpenCode / platform session id (hosted). */
  sessionId?: string;
}

/** Binding between a browser adapter and a controller session. */
export interface SessionBinding {
  /** Internal browser-control session id (QueuedSession.id). */
  browserSessionId: string;
  adapterId: string;
  userId?: string;
  /** Hosted controller session that owns this tab. */
  controllerSessionId?: string;
}

/**
 * Tracks which adapter/tab belongs to which controller session.
 * Hosted mode enforces one adapter binding per controller session and rejects
 * cross-user / cross-session access.
 */
export class TenancyRegistry {
  private byBrowserSession = new Map<string, SessionBinding>();
  private byControllerSession = new Map<string, string>(); // controllerSessionId -> browserSessionId
  private byAdapter = new Map<string, string>(); // adapterId -> browserSessionId

  constructor(public readonly mode: BrokerMode) {}

  register(binding: SessionBinding) {
    if (this.mode === 'hosted') {
      if (!binding.userId || !binding.controllerSessionId)
        throw new SessionError(
          'tenancy_required',
          'hosted bindings require userId and controllerSessionId',
        );
      const existing = this.byControllerSession.get(binding.controllerSessionId);
      if (existing && existing !== binding.browserSessionId)
        throw new SessionError(
          'session_already_bound',
          'this controller session already has a bound browser tab; close it before pairing again',
        );
      this.byControllerSession.set(binding.controllerSessionId, binding.browserSessionId);
    }
    this.byBrowserSession.set(binding.browserSessionId, binding);
    this.byAdapter.set(binding.adapterId, binding.browserSessionId);
  }

  unregisterBrowserSession(browserSessionId: string) {
    const binding = this.byBrowserSession.get(browserSessionId);
    if (!binding) return;
    this.byBrowserSession.delete(browserSessionId);
    this.byAdapter.delete(binding.adapterId);
    if (binding.controllerSessionId)
      this.byControllerSession.delete(binding.controllerSessionId);
  }

  bindingForBrowserSession(browserSessionId: string): SessionBinding | undefined {
    return this.byBrowserSession.get(browserSessionId);
  }

  bindingForAdapter(adapterId: string): SessionBinding | undefined {
    const id = this.byAdapter.get(adapterId);
    return id ? this.byBrowserSession.get(id) : undefined;
  }

  bindingForController(controllerSessionId: string): SessionBinding | undefined {
    const id = this.byControllerSession.get(controllerSessionId);
    return id ? this.byBrowserSession.get(id) : undefined;
  }

  /**
   * Authorize a controller to use a browser session id (or 'last' in local mode).
   * Hosted mode never resolves 'last' and requires an exact owned session.
   */
  authorizeSessionAccess(
    identity: ControllerIdentity,
    sessionKey: string,
  ): { ok: true; browserSessionId: string } | { ok: false; code: string; message: string } {
    if (this.mode === 'local') {
      return { ok: true, browserSessionId: sessionKey };
    }
    if (!identity.userId || !identity.sessionId)
      return {
        ok: false,
        code: 'authentication_failed',
        message: 'hosted controllers require userId and sessionId',
      };
    if (sessionKey === 'last')
      return {
        ok: false,
        code: 'session_required',
        message: 'hosted mode does not support session alias "last"',
      };
    const binding = this.byBrowserSession.get(sessionKey);
    if (!binding)
      return { ok: false, code: 'session_not_found', message: 'session not found' };
    if (binding.userId !== identity.userId || binding.controllerSessionId !== identity.sessionId)
      return {
        ok: false,
        code: 'forbidden',
        message: 'session is bound to a different user or controller session',
      };
    return { ok: true, browserSessionId: sessionKey };
  }

  /**
   * Hosted: ensure a pair intent's tenancy matches the connecting controller context
   * when creating bindings. Also reject if that controller session already has a tab.
   */
  assertCanBindPair(
    identity: ControllerIdentity,
    intent: { userId?: string; sessionId?: string },
  ): void {
    if (this.mode !== 'hosted') return;
    if (!intent.userId || !intent.sessionId)
      throw new SessionError('tenancy_required', 'hosted pair intents require userId and sessionId');
    if (identity.userId && identity.userId !== intent.userId)
      throw new SessionError('forbidden', 'pair intent belongs to a different user');
    if (identity.sessionId && identity.sessionId !== intent.sessionId)
      throw new SessionError('forbidden', 'pair intent belongs to a different controller session');
    if (this.byControllerSession.has(intent.sessionId))
      throw new SessionError(
        'session_already_bound',
        'this controller session already has a bound browser tab',
      );
  }

  clear() {
    this.byBrowserSession.clear();
    this.byControllerSession.clear();
    this.byAdapter.clear();
  }
}
