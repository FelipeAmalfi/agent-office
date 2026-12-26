/** Unicode code points, so an emoji outside the BMP counts once. Presentation limit, not a contract. */
export const MAX_DRAFT_CHARACTERS = 2000;

export interface Draft {
  readonly text: string;
  /** Size of the last refused change, or null when the last change was accepted. */
  readonly refusedSize: number | null;
}

export const EMPTY_DRAFT: Draft = { text: '', refusedSize: null };

export function countCharacters(text: string): number {
  return Array.from(text).length;
}

export function isBlank(text: string): boolean {
  return text.trim() === '';
}

/** An oversized change is refused whole: truncating it would silently lose part of a paste. */
export function changeDraft(draft: Draft, text: string): Draft {
  const size = countCharacters(text);
  return size > MAX_DRAFT_CHARACTERS ? { text: draft.text, refusedSize: size } : { text, refusedSize: null };
}
