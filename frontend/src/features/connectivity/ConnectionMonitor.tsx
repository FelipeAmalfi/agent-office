import { ConnectionStatus } from '../../components/ConnectionStatus';
import type { HealthReader } from './health-reader';
import { useConnection } from './useConnection';

/** Without a reader the app is in local mode and nothing is checked. */
export function ConnectionMonitor({ reader }: { readonly reader: HealthReader | null }) {
  const { status, retry } = useConnection(reader);
  return <ConnectionStatus status={status} onRetry={retry} />;
}
