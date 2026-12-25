/** Closed DTOs of `GET /api/v1/spaces/{spaceId}` (contracts/openapi.yaml 0.2.0). */
export const spaceCurrencies = ['BRL', 'USD'] as const;
export const MAX_LIMIT_MINOR = 2_147_483_647;

export interface SpaceResponse {
  readonly id: string;
  readonly displayName: string;
  readonly budget: {
    readonly currency: (typeof spaceCurrencies)[number];
    readonly limitMinor: number;
  };
}

/** Outcomes carry no server text, status or cause, so nothing raw can reach the UI or a log. */
export type SpaceResult =
  | { readonly kind: 'space'; readonly space: SpaceResponse }
  | { readonly kind: 'unauthenticated' }
  | { readonly kind: 'not-available' }
  | { readonly kind: 'failed' };

export interface SpaceApiConfig {
  /** Backend origin from trusted build configuration, never from user input or a response. */
  readonly baseUrl: string;
  /** Development only: permits plain HTTP to this machine. Everything else requires HTTPS. */
  readonly allowLoopbackHttp?: boolean;
}

export interface SpaceRequest {
  readonly spaceId: string;
  /** Read once per request; the value is only placed in the Authorization header. */
  readonly accessToken: () => string | null;
  readonly signal: AbortSignal;
}

const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const compactToken = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const MAX_TOKEN_LENGTH = 8192;
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];

/** Returns null unless the base is a bare trusted origin and the id is a canonical UUIDv4. */
export function spaceUrl({ baseUrl, allowLoopbackHttp = false }: SpaceApiConfig, spaceId: string): URL | null {
  if (!uuid4.test(spaceId) || /[?#]/.test(baseUrl) || !URL.canParse(baseUrl)) return null;
  const base = new URL(baseUrl);
  if (base.username || base.password || base.pathname !== '/') return null;
  const secure = base.protocol === 'https:'
    || (allowLoopbackHttp && base.protocol === 'http:' && loopbackHosts.includes(base.hostname));
  return secure ? new URL(`/api/v1/spaces/${spaceId}`, base.origin) : null;
}

function isClosedRecord(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** Copies only validated fields; anything outside the closed contract yields null. */
export function parseSpace(value: unknown): SpaceResponse | null {
  if (!isClosedRecord(value, ['id', 'displayName', 'budget'])) return null;
  const { id, displayName, budget } = value;
  if (typeof id !== 'string' || !uuid4.test(id) || typeof displayName !== 'string') return null;
  // JSON Schema counts code points, not UTF-16 units.
  const nameLength = Array.from(displayName).length;
  if (nameLength < 1 || nameLength > 120) return null;
  if (!isClosedRecord(budget, ['currency', 'limitMinor'])) return null;
  const { limitMinor } = budget;
  const currency = spaceCurrencies.find((code) => code === budget.currency);
  if (!currency || typeof limitMinor !== 'number' || !Number.isInteger(limitMinor)) return null;
  if (limitMinor < 0 || limitMinor > MAX_LIMIT_MINOR) return null;
  return { id, displayName, budget: { currency, limitMinor } };
}

/** One attempt, no retry. Never rejects; without a valid destination and token it sends nothing. */
export async function readSpace(config: SpaceApiConfig, request: SpaceRequest): Promise<SpaceResult> {
  try {
    const url = spaceUrl(config, request.spaceId);
    if (!url) return { kind: 'failed' };
    const token = request.accessToken();
    if (token === null || token.length > MAX_TOKEN_LENGTH || !compactToken.test(token)) return { kind: 'unauthenticated' };

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: request.signal,
    });
    // Both statuses already mean "no data", so their bodies are never read.
    if (response.status === 401) return { kind: 'unauthenticated' };
    if (response.status === 404) return { kind: 'not-available' };
    const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
    if (response.status !== 200 || mediaType !== 'application/json' || response.headers.get('Cache-Control') !== 'no-store') {
      return { kind: 'failed' };
    }
    const space = parseSpace(await response.json());
    return space?.id === request.spaceId ? { kind: 'space', space } : { kind: 'failed' };
  } catch {
    // Network, CORS, redirect, abort or JSON errors: drop the cause, which may quote request data.
    return { kind: 'failed' };
  }
}
