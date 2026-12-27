import { describe, expect, it } from 'vitest';
import type { ChatToolEntry } from '../shared/chat-note.js';
import { fileNameOf, leftBeside } from './comment-count.js';

let calls = 0;
const did = (name: string, path: string, content: string, more: object = {}): ChatToolEntry[] => {
  const id = `c${++calls}`;
  return [{ kind: 'call', id, name, arguments: JSON.stringify({ path, ...more }) }, { kind: 'result', id, content }];
};
const waits = (as: string): string => `Replaced 1 occurrence in plan.md. It is not written into the note: it waits as ${as} for the owner to accept, reject or answer in one click.`;
const none = { proposals: 0, questions: 0, comments: 0 };

describe('leftBeside', () => {
  it('counts places with another wording, questions with answers and remarks per note', () => {
    const entries = [
      ...did('vault_propose', 'reisen.md', waits('one change at "2023"')),
      ...did('vault_comment_add', 'notes:plan.md', 'Opened thread x.'),
      ...did('vault_edit', 'reisen.md', waits('one change in 3 places ("2023", the top)')),
      ...did('vault_comment_add', 'reisen.md', 'Opened thread y.', { wordings: [{ label: 'A' }] }),
    ];
    expect(leftBeside(entries)).toEqual([
      { ...none, path: 'reisen.md', proposals: 4, questions: 1 },
      { ...none, path: 'notes:plan.md', comments: 1 },
    ]);
  });

  it('counts nothing that failed, has no answer yet, or was written into the note', () => {
    const [open] = did('vault_comment_add', 'a.md', '');
    expect(leftBeside([...did('vault_comment_add', 'a.md', 'Error: no such quote.'), open!, ...did('vault_edit', 'a.md', 'Replaced 1 occurrence in a.md.'), ...did('vault_read', 'a.md', 'text')])).toEqual([]);
  });

  it('reads arguments kept as an object', () => {
    expect(leftBeside([{ kind: 'call', id: 'a', name: 'vault_comment_add', arguments: { path: 'a.md' } }, { kind: 'result', id: 'a', content: 'Opened' }])).toEqual([{ ...none, path: 'a.md', comments: 1 }]);
  });

  it('names the note by its file', () => {
    expect([fileNameOf('concepts/Export concept.md'), fileNameOf('notes:plan.md')]).toEqual(['Export concept.md', 'plan.md']);
  });
});
