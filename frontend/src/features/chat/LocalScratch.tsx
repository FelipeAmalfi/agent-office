import { Badge, Button, ErrorText, Eyebrow, Field, Help, Label, Panel, PanelHeader, Textarea } from '@agent-office/design-system';
import './chat.css';
import { useRef, useState } from 'react';
import { useTranslation } from '../../i18n/locale-context';
import { formatScratchCount } from './chat-copy';
import { changeDraft, countCharacters, EMPTY_DRAFT, isBlank, MAX_DRAFT_CHARACTERS } from './draft';

const formatCount = (value: number) => value.toLocaleString('pt-BR');

/** The draft lives only in this component's memory. The caller's `key` decides which scope owns it. */
export function LocalScratch({ hasSpace }: { readonly hasSpace: boolean }) {
  const t = useTranslation('chat');
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const field = useRef<HTMLTextAreaElement>(null);

  function clear() {
    setDraft(EMPTY_DRAFT);
    // The button becomes disabled, which would otherwise drop keyboard focus.
    field.current?.focus();
  }

  return (
    <Panel aria-labelledby="chat-scratch-title">
      <PanelHeader><Eyebrow>{t('scratchEyebrow')}</Eyebrow><Badge tone="warn">{t('scratchBadge')}</Badge></PanelHeader>
      <h2 id="chat-scratch-title" className="ao-ui-heading">{t('scratchTitle')}</h2>
      {!hasSpace && <p className="ao-ui-description">{t('scratchNoSpace')}</p>}
      <p className="ao-ui-description">{t('scratchRetention')}</p>
      <Field>
        <Label htmlFor="chat-draft">{t('scratchLabel')}</Label>
        {/* Spell checking stays off because some browsers send the text to a remote service. */}
        <Textarea
          ref={field}
          id="chat-draft"
          rows={8}
          autoComplete="off"
          spellCheck={false}
          value={draft.text}
          aria-invalid={draft.refused || undefined}
          aria-describedby={draft.refused ? 'chat-draft-status chat-draft-error' : 'chat-draft-status'}
          onChange={(event) => {
            const text = event.target.value;
            setDraft((current) => changeDraft(current, text));
          }}
        />
      </Field>
      <Help id="chat-draft-status" className="chat-status" role="status" aria-live="polite" aria-atomic="true">
        {formatScratchCount(t(isBlank(draft.text) ? 'countBlank' : 'count'), { count: formatCount(countCharacters(draft.text)), limit: formatCount(MAX_DRAFT_CHARACTERS) })}
      </Help>
      {draft.refused && (
        <ErrorText id="chat-draft-error" className="chat-status" role="alert">
          {t('scratchRefused')}
        </ErrorText>
      )}
      <Button type="button" variant="quiet" className="chat-clear" disabled={draft.text === '' && !draft.refused} onClick={clear}>{t('scratchClear')}</Button>
    </Panel>
  );
}
