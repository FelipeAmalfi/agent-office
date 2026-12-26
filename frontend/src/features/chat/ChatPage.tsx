import { resolveRuns, type RunsState } from '../mission-control/runs';
import { SessionNotice } from '../session/SessionNotice';
import type { SessionState } from '../session/session';
import { LocalScratch } from './LocalScratch';
import { SpaceContextPanel } from './SpaceContextPanel';

interface ChatPageProps {
  readonly session: SessionState;
  readonly runs: RunsState;
}

/** The contract has no chat operation yet: this page only offers a local scratch, never a conversation. */
export function ChatPage({ session, runs }: ChatPageProps) {
  switch (session.kind) {
    case 'unavailable':
      return <LocalScratch key={JSON.stringify([session.kind])} hasSpace={false} />;
    case 'authorized': {
      const { spaceKey, displayName } = session.space;
      return (
        <div className="chat-grid">
          {/* The key is opaque and scoped to the session, so a new sign-in or Space starts empty. */}
          <LocalScratch key={JSON.stringify([session.kind, spaceKey])} hasSpace />
          <SpaceContextPanel displayName={displayName} runs={resolveRuns(runs, spaceKey)} />
        </div>
      );
    }
    default:
      return <SessionNotice kind={session.kind} />;
  }
}
