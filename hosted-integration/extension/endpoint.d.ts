export function isAllowedEndpoint(endpoint: string): boolean;
export function pairPageOriginForEndpoint(endpoint: string): string | null;
export function isAllowedPairPostMessage(endpoint: string, pageOrigin: string): boolean;
export function isLocalEndpoint(endpoint: string): boolean;
