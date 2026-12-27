import { describe, expect, it } from 'vitest';
import { projectWhiteboardOutline } from './document';
import type { WhiteboardContent } from './document';

function content(overrides: Partial<WhiteboardContent> = {}): WhiteboardContent {
  return { title: 'Plan', description: null, steps: [], openQuestion: null, ...overrides };
}

describe('Whiteboard documentary outline', () => {
  it('W09 preserves title, objective presence and explicit absent question without inferred content', () => {
    expect(projectWhiteboardOutline(content())).toEqual({
      title: 'Plan', objective: { kind: 'missing' }, steps: [], question: { kind: 'missing' },
    });
    expect(projectWhiteboardOutline(content({ description: 'Objective' }))).toEqual({
      title: 'Plan', objective: { kind: 'present', text: 'Objective' }, steps: [], question: { kind: 'missing' },
    });
  });

  it('W10 preserves empty, single and multiple ordered steps, with distinct IDs despite duplicate titles', () => {
    expect(projectWhiteboardOutline(content()).steps).toEqual([]);
    const first = { id: 'z', title: 'Same' };
    const second = { id: 'a', title: 'Same' };
    const third = { id: 'm', title: 'Other' };
    expect(projectWhiteboardOutline(content({ steps: [first] })).steps)
      .toEqual([{ ...first, ordinal: 1 }]);
    expect(projectWhiteboardOutline(content({ steps: [first, second, third] })).steps)
      .toEqual([{ ...first, ordinal: 1 }, { ...second, ordinal: 2 }, { ...third, ordinal: 3 }]);
  });

  it('W11 preserves exact linked step identity and unassigned question even with duplicate step titles', () => {
    const steps = [{ id: 'one', title: 'Same' }, { id: 'two', title: 'Same' }];
    const question = { id: 'question', text: 'Pending', stepId: 'two' };
    expect(projectWhiteboardOutline(content({ steps, openQuestion: question })).question)
      .toEqual({ kind: 'present', ...question });
    const unassigned = { ...question, stepId: null };
    expect(projectWhiteboardOutline(content({ steps, openQuestion: unassigned })).question)
      .toEqual({ kind: 'present', ...unassigned });
  });

  it('W12 produces a deterministic deeply frozen detached outline containing only defined fields', () => {
    const row = { id: 's', title: 'Task', omitted: 'not projected' };
    const question = { id: 'q', text: 'Pending', stepId: 's', omitted: 'not projected' };
    const input = { title: 'Plan', description: 'Objective', steps: [row], openQuestion: question, omitted: 'not projected' };
    const original = JSON.stringify(input);
    const projected = projectWhiteboardOutline(input);
    const expected = {
      title: 'Plan', objective: { kind: 'present', text: 'Objective' },
      steps: [{ id: 's', title: 'Task', ordinal: 1 }],
      question: { kind: 'present', id: 'q', text: 'Pending', stepId: 's' },
    };
    expect(projected).toEqual(expected);
    expect(projectWhiteboardOutline(input)).toEqual(projected);
    expect(JSON.stringify(input)).toBe(original);
    for (const value of [projected, projected.objective, projected.steps, projected.steps[0], projected.question]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    expect(projected.steps[0]).not.toBe(row);
    expect(projected.question).not.toBe(question);
    expect(Object.isFrozen(input)).toBe(false);
    expect(Object.isFrozen(input.steps)).toBe(false);
    expect(Object.isFrozen(row)).toBe(false);
    expect(Object.isFrozen(question)).toBe(false);
    row.title = 'Other';
    question.text = 'Other';
    input.steps.pop();
    expect(projected).toEqual(expected);
    const empty = projectWhiteboardOutline(content());
    expect(Object.isFrozen(empty.objective)).toBe(true);
    expect(Object.isFrozen(empty.question)).toBe(true);
    expect(Object.isFrozen(empty.steps)).toBe(true);
  });
});
