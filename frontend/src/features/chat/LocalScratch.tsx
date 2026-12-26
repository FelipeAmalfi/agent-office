import { Badge, Button, ErrorText, Eyebrow, Field, Help, Label, Panel, PanelHeader, Textarea } from '@agent-office/design-system';
import './chat.css';
import { useRef, useState } from 'react';
import { changeDraft, countCharacters, EMPTY_DRAFT, isBlank, MAX_DRAFT_CHARACTERS } from './draft';

const formatCount = (value: number) => value.toLocaleString('pt-BR');

/** The draft lives only in this component's memory. The caller's `key` decides which scope owns it. */
export function LocalScratch({ hasSpace }: { readonly hasSpace: boolean }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const field = useRef<HTMLTextAreaElement>(null);

  function clear() {
    setDraft(EMPTY_DRAFT);
    // The button becomes disabled, which would otherwise drop keyboard focus.
    field.current?.focus();
  }

  return (
    <Panel aria-labelledby="chat-scratch-title">
      <PanelHeader><Eyebrow>RASCUNHO</Eyebrow><Badge tone="warn">Não será enviado</Badge></PanelHeader>
      <h2 id="chat-scratch-title" className="ao-ui-heading">Rascunho local</h2>
      {!hasSpace && <p className="ao-ui-description">Esta tela funciona sem login e sem Space.</p>}
      <p className="ao-ui-description">O texto não é enviado, não é salvo e não gera histórico. Ele é descartado ao navegar para outra tela do Office ou recarregar.</p>
      <Field>
        <Label htmlFor="chat-draft">Texto do rascunho</Label>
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
        {isBlank(draft.text) && 'Rascunho vazio. '}{formatCount(countCharacters(draft.text))} de {formatCount(MAX_DRAFT_CHARACTERS)} caracteres
      </Help>
      {draft.refused && (
        <ErrorText id="chat-draft-error" className="chat-status" role="alert">
          Limite de 2.000 caracteres; alteração não aplicada. O rascunho anterior foi mantido.
        </ErrorText>
      )}
      <Button type="button" variant="quiet" className="chat-clear" disabled={draft.text === '' && !draft.refused} onClick={clear}>Limpar rascunho</Button>
    </Panel>
  );
}
