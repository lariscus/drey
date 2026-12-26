import { describe, expect, it } from 'vitest';
import { MrsfSidecar, rangeOf, waitingProposals, wordingsOf } from '../review';
import { harness, NOTE } from './comments.fixture';
import { placedWordings } from './wordings';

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

  it('are named to a model that reads the comments, and to one that reads the note', async () => {
    const { answer, files, tools } = ask([
      { label: 'Sea', old_text: 'Soft forest ambience.', new_text: 'Quiet sea.' },
      { label: 'Nothing', old_text: 'Soft forest ambience.', new_text: '' },
    ]);
    await answer;
    const listed = (await tools.call('vault_comments', { path: 'game.md' }, ASSISTANT)).content[0]!.text;
    expect(listed).toContain('offers "Sea": line 5 "Soft forest ambience." → "Quiet sea."');
    expect(listed).toContain('offers "Nothing": line 5 "Soft forest ambience." → "" (taken away)');
    const told = waitingProposals(files['game.md.review.yaml']!, NOTE)!;
    expect(told).toContain('1 question waits');
    expect(told).toContain('{"line":5,"section":"Game","by":"Assistant","question":"Forest or sea?","answer":"Sea","old":"Soft forest ambience.","new":"Quiet sea."}');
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

  it.each([
    ['a row with its line break', '| 2023 | Harz |\n| 2024 | Ulm |\n', '| 2023 | Harz |\n', '| 2023 | Rügen |\n', '| 2023 | Rügen |\n| 2024 | Ulm |\n'],
    ['a row with a line break in the old text alone', '| 2023 | Harz |\n| 2024 | Ulm |\n', '| 2023 | Harz |\n', '| 2023 | Rügen |', '| 2023 | Rügen |\n| 2024 | Ulm |\n'],
    ['an item with its indent', '- a\n  - b\n- d\n', '  - b\n', '  - c\n', '- a\n  - c\n- d\n'],
    ['an item with another indent', '- a\n  - b\n- d\n', '  - b\n', '    - b\n', '- a\n    - b\n- d\n'],
    ['words without blanks around them', 'Eins zwei drei.\n', 'zwei', 'vier', 'Eins vier drei.\n'],
    ['words with another blank before them than the note has', 'Eins\nzwei drei.\n', ' zwei', ' vier', 'Eins\nvier drei.\n'],
    ['a line taken away', 'Eins.\nZwei.\nDrei.\n', 'Zwei.\n', '', 'Eins.\nDrei.\n'],
  ])('replace exactly what they name: %s', (_, note, oldText, newText, after) => {
    const placed = placedWordings(note, [{ label: 'A', oldText, newText }]);
    const [wording] = typeof placed === 'string' ? [] : placed;
    const range = rangeOf(note, wording!)!;
    expect(note.slice(0, range.from) + wording!.x_drey_proposed + note.slice(range.to)).toBe(after);
  });
});
