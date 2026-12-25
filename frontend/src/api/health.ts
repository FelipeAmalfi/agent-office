export type HealthErrorKind = 'configuration' | 'response' | 'unavailable';

export class HealthError extends Error {
  constructor(readonly kind: HealthErrorKind, message: string) {
    super(message);
    this.name = 'HealthError';
  }
}

export interface HealthResponse {
  readonly status: 'ok';
}

/** Only the startup health contract is implemented; no authenticated domain calls. */
export function healthUrl(baseUrl: string): URL {
  const raw = baseUrl.trim();
  if (raw.includes('?') || raw.includes('#')) throw new HealthError('configuration', 'URL de API inválida');
  let url: URL;
  try { url = new URL(raw); } catch { throw new HealthError('configuration', 'URL de API inválida'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new HealthError('configuration', 'URL de API inválida');
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/health`;
  return url;
}

function isHealthResponse(value: unknown): value is HealthResponse {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'status') && 'status' in value && value.status === 'ok';
}

export async function fetchHealth(baseUrl: string, signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(healthUrl(baseUrl), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (response.status !== 200) throw new HealthError('unavailable', 'A API não respondeu com sucesso');
  let data: unknown;
  try { data = await response.json(); } catch {
    if (signal?.aborted) throw signal.reason;
    throw new HealthError('response', 'Resposta de saúde inválida');
  }
  if (!isHealthResponse(data)) throw new HealthError('response', 'Resposta de saúde inválida');
  return { status: data.status };
}
