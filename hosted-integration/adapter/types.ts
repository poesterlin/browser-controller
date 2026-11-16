/** Minimal socket surface used by adapter request helpers (ws or hosted transport). */
export interface AdapterSocket {
  readyState: number;
  send(data: string, cb?: (error?: Error) => void): void;
  on(event: 'message', listener: (raw: unknown) => void): void;
  off(event: 'message', listener: (raw: unknown) => void): void;
  close?(): void;
}

export const SOCKET_OPEN = 1;
