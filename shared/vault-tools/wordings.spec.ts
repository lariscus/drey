import { describe, expect, it } from 'vitest';
import { MrsfSidecar, wordingsOf } from '../review';
import { harness, NOTE } from './comments.fixture';

const ASSISTANT = { author: 'Assistant' } as const;

function ask(wordings: unknown) {
  const h = harness({ withSidecar: false });
  return { ...h, answer: h.tools.call('vault_comment_add', { path: 'game.md', quote: 'Soft forest ambience.', text: 'Forest or sea?', wordings }, ASSISTANT) };
}

describe('the wordings of a question', () => {
  it('are kept with their places beside the question, and the note stays as it is', async () => {
    const { answer, files } = ask([
      { label: 'Forest', old_text: 'Soft forest ambience.', new_text: 'Quiet forest.' },
      { label: 'Sea', old_text: 'Soft forest ambience.', new_text: 'Quiet sea.' },
    ]);
    expect((await answer).isError).not.toBe(true);
    const read = MrsfSidecar.parse(files['game.md.review.yaml']!);
    const [comment] = read.ok ? read.sidecar.comments() : [];
    expect(wordingsOf(comment!).map(({ label, place }) => [label, place.selected_text, place.proposed, place.line])).toEqual([
      ['Forest', 'Soft forest ambience.', 'Quiet forest.', 5],
      ['Sea', 'Soft forest ambience.', 'Quiet sea.', 5],
    ]);
    expect(comment!.x_drey_proposed).toBeUndefined();
    expect(files['game.md']).toBe(NOTE);
  });

  it.each([
    ['no list', 'x'],
    ['no label', [{ old_text: 'Soft', new_text: 'x' }]],
    ['a passage that is not there', [{ label: 'A', old_text: 'jump', new_text: 'x' }]],
    ['too many', Array.from({ length: 5 }, () => ({ label: 'A', old_text: 'Soft', new_text: 'x' }))],
  ])('with %s open no comment', async (_, wordings) => {
    const { answer, files } = ask(wordings);
    const result = await answer;
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('No comment was opened');
    expect(files['game.md.review.yaml']).toBeUndefined();
  });
});
