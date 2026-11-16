import { randomBytes, randomUUID } from 'node:crypto';

export interface PairIntent {
  code: string;
  adapterId: string;
  expires: number;
  /** Hosted: owning user */
  userId?: string;
  /** Hosted: OpenCode / controller session that will own the tab */
  sessionId?: string;
}

export interface CreatePairIntentInput {
  userId?: string;
  sessionId?: string;
  /** Time-to-live in ms (default 5 minutes) */
  ttlMs?: number;
}

export class PairingStore {
  private pairing = new Map<string, PairIntent>();

  create(input: CreatePairIntentInput = {}): PairIntent {
    const code = randomBytes(4).toString('hex');
    const adapterId = randomUUID();
    const intent: PairIntent = {
      code,
      adapterId,
      expires: Date.now() + (input.ttlMs ?? 300_000),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    };
    this.pairing.set(code, intent);
    return intent;
  }

  /** Consume a one-time pair code. Returns null if missing, expired, or adapter mismatch. */
  consume(code: string, adapterId: string): PairIntent | null {
    const pair = this.pairing.get(code);
    if (!pair || pair.expires < Date.now() || pair.adapterId !== adapterId) return null;
    this.pairing.delete(code);
    return pair;
  }

  peek(code: string): PairIntent | undefined {
    return this.pairing.get(code);
  }

  clear() {
    this.pairing.clear();
  }
}
