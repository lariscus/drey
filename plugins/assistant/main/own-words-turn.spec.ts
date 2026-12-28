import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../shared/conversation';
import { ownWords, typedOf } from './own-words-turn';

const turn = (text: string, meta: ChatNoteTurn['meta'] = {}, role: ChatNoteTurn['role'] = 'user'): ChatNoteTurn => ({ role, text, meta }) as unknown as ChatNoteTurn;

describe('what he typed in a chat', () => {
  it('is all, the parts beside a paste, or the first paragraph where nobody saw it', () => {
    const text = '> quoted\n\nErster.\n\nZweiter.';
    expect(ownWords([turn(text, { typed: true }), turn(text, { typed: 'Erster.\n\n\uFFFC' }), turn(text), turn('Antwort.', {}, 'assistant'), turn('Ja', { answers: [] })])).toEqual(['Erster.\n\nZweiter.', 'Erster.\n\n\uFFFC', 'Erster.']);
  });

  it('is nothing of a press, and stays known of a question that is asked again', () => {
    const question = 'Was steht da?';
    expect(typedOf([], { question, typed: true, goOn: true })).toBe('');
    expect(typedOf([], { question, errand: { vaultId: 'v', path: 'a.md', line: 'x' } as never })).toBe('');
    expect(typedOf([turn(question, { typed: '\uFFFC' })], { question, again: true })).toBe('\uFFFC');
    expect(typedOf([], { question })).toBeUndefined();
  });
});
