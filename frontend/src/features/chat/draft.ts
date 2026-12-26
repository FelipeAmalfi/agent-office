/** Unicode code points, so an emoji outside the BMP counts once. Presentation limit, not a contract. */
export const MAX_DRAFT_CHARACTERS = 2000;

export interface Draft {
  readonly text: string;
  /** Whether the last attempted change was refused. No attempted content or length is kept. */
  readonly refused: boolean;
}

export const EMPTY_DRAFT: Draft = { text: '', refused: false };

export function countCharacters(text: string): number {
  // Saturate at limit + 1, without allocating an array or traversing an oversized paste.
  let count = 0;
  const points = text[Symbol.iterator]();
  while (count <= MAX_DRAFT_CHARACTERS && !points.next().done) {
    count += 1;
  }
  return count;
}

export function isBlank(text: string): boolean {
  return text.trim() === '';
}

/** An oversized change is refused whole: truncating it would silently lose part of a paste. */
export function changeDraft(draft: Draft, text: string): Draft {
  return countCharacters(text) > MAX_DRAFT_CHARACTERS
    ? { text: draft.text, refused: true }
    : { text, refused: false };
}
