import { describe, expect, it } from 'vitest';
import { compareWhiteboardContent } from './document';
import type { WhiteboardContent, WhiteboardStep } from './document';

const step = (id: string, title: string): WhiteboardStep => ({ id, title });
const content = (changes: Partial<WhiteboardContent> = {}): WhiteboardContent => ({
  title: 'Planning',
  description: null,
  steps: [],
  openQuestion: null,
  ...changes,
});

describe('Whiteboard semantic content comparison', () => {
  it('returns deterministic frozen empty changes for equivalent content', () => {
    const previous = content({ steps: [step('id-1', 'Task')], openQuestion: { id: 'q', text: 'Question', stepId: null } });
    const next = content({ steps: [step('id-1', 'Task')], openQuestion: { id: 'q', text: 'Question', stepId: null } });
    const result = compareWhiteboardContent(previous, next);
    expect(result).toEqual([]);
    expect(compareWhiteboardContent(previous, next)).toEqual(result);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('keeps stable IDs and group orders even with duplicate titles', () => {
    const previous = content({ steps: [step('A', 'Same'), step('B', 'Same'), step('C', 'Old'), step('D', 'Same')] });
    const next = content({ steps: [step('N', 'Same'), step('B', 'Renamed'), step('C', 'New'), step('M', 'Same')] });
    expect(compareWhiteboardContent(previous, next)).toEqual([
      { kind: 'step-removed', id: 'A', title: 'Same' },
      { kind: 'step-removed', id: 'D', title: 'Same' },
      { kind: 'step-changed', id: 'B', before: 'Same', after: 'Renamed' },
      { kind: 'step-changed', id: 'C', before: 'Old', after: 'New' },
      { kind: 'step-added', id: 'N', title: 'Same' },
      { kind: 'step-added', id: 'M', title: 'Same' },
    ]);
  });

  it('compares actual relative order of common step identities, not absolute indices', () => {
    const previous = content({ steps: [step('A', 'Same'), step('R', 'Remove'), step('B', 'Same'), step('C', 'Same')] });
    const next = content({ steps: [step('C', 'Same'), step('N', 'Add'), step('B', 'Same'), step('A', 'Same')] });
    expect(compareWhiteboardContent(previous, next)).toEqual([
      { kind: 'step-removed', id: 'R', title: 'Remove' },
      { kind: 'step-added', id: 'N', title: 'Add' },
      { kind: 'steps-reordered', before: ['A', 'B', 'C'], after: ['C', 'B', 'A'] },
    ]);
    expect(compareWhiteboardContent(content({ steps: [step('A', 'Same')] }), content({ steps: [step('B', 'Same')] }))).toEqual([
      { kind: 'step-removed', id: 'A', title: 'Same' },
      { kind: 'step-added', id: 'B', title: 'Same' },
    ]);
    expect(compareWhiteboardContent(previous, content({ steps: [step('N', 'Add'), step('A', 'Same')] }))).toEqual([
      { kind: 'step-removed', id: 'R', title: 'Remove' },
      { kind: 'step-removed', id: 'B', title: 'Same' },
      { kind: 'step-removed', id: 'C', title: 'Same' },
      { kind: 'step-added', id: 'N', title: 'Add' },
    ]);
  });

  it('preserves title and objective before/after values and explicit absence', () => {
    const previous = content();
    const next = content({ title: 'Further planning', description: 'Objective' });
    expect(compareWhiteboardContent(previous, next)).toEqual([
      { kind: 'title', before: 'Planning', after: 'Further planning' },
      { kind: 'description', before: null, after: 'Objective' },
    ]);
    expect(compareWhiteboardContent(next, previous)).toEqual([
      { kind: 'title', before: 'Further planning', after: 'Planning' },
      { kind: 'description', before: 'Objective', after: null },
    ]);
  });

  it('keeps absent questions and changed IDs, text and references distinct', () => {
    const previous = content({ steps: [step('S', 'Task')] });
    const question = { id: 'question-1', text: 'Question', stepId: null };
    const next = { ...previous, openQuestion: question };
    expect(compareWhiteboardContent(previous, next)).toEqual([{ kind: 'question', before: null, after: question }]);
    expect(compareWhiteboardContent(next, previous)).toEqual([{ kind: 'question', before: question, after: null }]);
    for (const changedQuestion of [
      { ...question, id: 'question-2' },
      { ...question, text: 'Other question' },
      { ...question, stepId: 'S' },
    ]) {
      expect(compareWhiteboardContent(next, { ...next, openQuestion: changedQuestion }))
        .toEqual([{ kind: 'question', before: question, after: changedQuestion }]);
    }
  });

  it('returns deeply immutable values detached from both caller snapshots', () => {
    const oldSteps = [step('one', 'Initial'), step('two', 'Other')];
    const newSteps = [step('two', 'Other'), step('one', 'Updated')];
    const oldQuestion = { id: 'Q', text: 'Initial', stepId: null };
    const newQuestion = { id: 'Q', text: 'Updated', stepId: 'one' };
    const previous = content({ steps: oldSteps, openQuestion: oldQuestion });
    const next = content({ steps: newSteps, openQuestion: newQuestion });
    const snapshot = JSON.stringify([previous, next]);
    const changes = compareWhiteboardContent(previous, next);
    expect(compareWhiteboardContent(previous, next)).toEqual(changes);
    expect(JSON.stringify([previous, next])).toBe(snapshot);
    expect(Object.isFrozen(changes)).toBe(true);
    expect(changes.every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(oldSteps)).toBe(false);
    expect(Object.isFrozen(newSteps)).toBe(false);
    expect(Object.isFrozen(oldQuestion)).toBe(false);
    expect(Object.isFrozen(newQuestion)).toBe(false);

    const order = changes.find(change => change.kind === 'steps-reordered');
    const question = changes.find(change => change.kind === 'question');
    expect(order?.before).toEqual(['one', 'two']);
    expect(order?.after).toEqual(['two', 'one']);
    expect(Object.isFrozen(order?.before)).toBe(true);
    expect(Object.isFrozen(order?.after)).toBe(true);
    expect(question?.before).not.toBe(oldQuestion);
    expect(question?.after).not.toBe(newQuestion);
    expect(Object.isFrozen(question?.before)).toBe(true);
    expect(Object.isFrozen(question?.after)).toBe(true);
    oldQuestion.text = 'External change';
    newQuestion.text = 'External change';
    oldSteps.reverse();
    newSteps.reverse();
    expect(order?.before).toEqual(['one', 'two']);
    expect(order?.after).toEqual(['two', 'one']);
    expect(question?.before?.text).toBe('Initial');
    expect(question?.after?.text).toBe('Updated');
  });
});
