import { currencies, MAX_BUDGET_MINOR } from '../domain/budget';
import type { Currency } from '../domain/budget';

export { MAX_BUDGET_MINOR as MAX_LIMIT_MINOR } from '../domain/budget';

/** Closed DTO of `GET /api/v1/spaces/{spaceId}` (contracts/openapi.yaml 0.2.0). */
export interface SpaceResponse {
  readonly id: string;
  readonly displayName: string;
  readonly budget: {
    readonly currency: Currency;
    readonly limitMinor: number;
  };
}

/** Outcomes carry no server text or cause, so nothing raw can reach the UI or a log. */
export type SpaceResult =
  | { readonly kind: 'space'; readonly space: SpaceResponse }
  /** Any 401. `conformant` is false when its headers break the contract or CORS hides them. */
  | { readonly kind: 'rejected'; readonly conformant: boolean }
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
  /** Only ever placed in the Authorization header. */
  readonly accessToken: string;
  readonly signal: AbortSignal;
}

const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const compactToken = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const MAX_TOKEN_LENGTH = 8192;
/** The largest contract DTO, fully escaped, stays under 2 KiB. */
export const MAX_BODY_BYTES = 16 * 1024;
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];

export function isAccessToken(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TOKEN_LENGTH && compactToken.test(value);
}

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
  const currency = currencies.find((code) => code === budget.currency);
  if (!currency || typeof limitMinor !== 'number' || !Number.isInteger(limitMinor)) return null;
  if (limitMinor < 0 || limitMinor > MAX_BUDGET_MINOR) return null;
  return { id, displayName, budget: { currency, limitMinor } };
}

/** Reads at most MAX_BODY_BYTES of real data, whatever Content-Length claims. Null means rejected. */
async function readBody(response: Response, signal: AbortSignal): Promise<string | null> {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > MAX_BODY_BYTES) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;
  const cancel = () => { reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      // Cancelling also ends the stream, so a partial body must not pass for a complete one.
      if (signal.aborted) return null;
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

/** Decides by status and headers; only a conformant 200 has its body read. */
async function interpret(response: Response, spaceId: string, signal: AbortSignal): Promise<SpaceResult> {
  if (signal.aborted) return { kind: 'failed' };
  const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
  const noStore = response.headers.get('Cache-Control') === 'no-store';
  const isProblem = noStore && mediaType === 'application/problem+json';
  if (response.status === 401) {
    return { kind: 'rejected', conformant: isProblem && response.headers.get('WWW-Authenticate') === 'Bearer' };
  }
  if (response.status === 404 && isProblem) return { kind: 'not-available' };
  if (response.status !== 200 || !noStore || mediaType !== 'application/json') return { kind: 'failed' };
  const body = await readBody(response, signal);
  const space = body === null ? null : parseSpace(JSON.parse(body));
  return space?.id === spaceId ? { kind: 'space', space } : { kind: 'failed' };
}

/** One attempt, no retry. Never rejects; without a valid destination and token it sends nothing. */
export async function readSpace(config: SpaceApiConfig, request: SpaceRequest): Promise<SpaceResult> {
  // Captured before any await, so a caller mutating the request cannot change what is verified.
  const { spaceId, accessToken, signal } = request;
  try {
    const url = spaceUrl(config, spaceId);
    if (!url || !isAccessToken(accessToken)) return { kind: 'failed' };
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    try {
      return await interpret(response, spaceId, signal);
    } finally {
      // Ignored bodies are dropped unread, which also frees the connection.
      if (!response.bodyUsed) response.body?.cancel().catch(() => undefined);
    }
  } catch {
    // Network, CORS, redirect, abort, decoding or JSON errors: drop the cause, which may quote data.
    return { kind: 'failed' };
  }
}
