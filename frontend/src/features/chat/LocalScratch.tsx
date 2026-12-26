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
    <section className="panel" aria-labelledby="chat-scratch-title">
      <div className="panel__header"><p className="eyebrow">RASCUNHO</p><span className="badge badge--warn">Não será enviado</span></div>
      <h2 id="chat-scratch-title">Rascunho local</h2>
      {!hasSpace && <p>Esta tela funciona sem login e sem Space.</p>}
      <p>O texto não é enviado, não é salvo e não gera histórico. Ele é descartado ao navegar para outra tela do Office ou recarregar.</p>
      <div className="field">
        <label htmlFor="chat-draft">Texto do rascunho</label>
        {/* Spell checking stays off because some browsers send the text to a remote service. */}
        <textarea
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
      </div>
      <p id="chat-draft-status" className="field-help" role="status" aria-live="polite" aria-atomic="true">
        {isBlank(draft.text) && 'Rascunho vazio. '}{formatCount(countCharacters(draft.text))} de {formatCount(MAX_DRAFT_CHARACTERS)} caracteres
      </p>
      {draft.refused && (
        <p id="chat-draft-error" className="field-message field-message--error" role="alert">
          Limite de 2.000 caracteres; alteração não aplicada. O rascunho anterior foi mantido.
        </p>
      )}
      <button type="button" className="button button--quiet" disabled={draft.text === '' && !draft.refused} onClick={clear}>Limpar rascunho</button>
    </section>
  );
}
