import { useEffect, useState } from 'react';
import { readHealth, type HealthReader, type HealthStatus } from './health-reader';

export const HEALTH_TIMEOUT_MS = 5000;

export type Connection = 'local' | 'checking' | 'online' | 'timeout' | Exclude<HealthStatus, 'available'>;

/** Checks liveness once per mount and once per retry. Give each reader its own mount through `key`. */
export function useConnection(reader: HealthReader | null) {
  const [status, setStatus] = useState<Connection>(reader ? 'checking' : 'local');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!reader) return;
    const controller = new AbortController();
    // Only the first of answer, deadline and cleanup counts; whatever comes later is stale.
    let current = true;
    const settle = (next: Connection) => {
      if (!current) return;
      current = false;
      clearTimeout(deadline);
      setStatus(next);
    };
    const deadline = setTimeout(() => {
      settle('timeout');
      controller.abort();
    }, HEALTH_TIMEOUT_MS);
    void readHealth(reader, controller.signal).then(({ status: read }) => { settle(read === 'available' ? 'online' : read); });
    return () => {
      current = false;
      clearTimeout(deadline);
      controller.abort();
    };
  }, [reader, attempt]);

  const retry = () => {
    setStatus('checking');
    setAttempt((value) => value + 1);
  };
  const shown: Connection = reader ? status : 'local';
  return { status: shown, retry };
}
