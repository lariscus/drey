import { expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../../shared/conversation';
import { createI18n, loadCatalog } from '../../../../shared/i18n';
import { turnSteps } from './turn-steps';

const i18n = createI18n({ locale: 'en', catalog: loadCatalog('en') });

function label(...answers: readonly string[]): string | undefined {
  const tool = answers.flatMap((content, at) => [
    { kind: 'call' as const, id: `c${at}`, name: 'vault_insert_picture', arguments: { path: 'trips/plan.md' } },
    { kind: 'result' as const, id: `c${at}`, content },
  ]);
  const turn: ChatNoteTurn = { role: 'assistant', at: '2026-12-27T10:00:00', text: '', attachments: [], context: [], contextStatus: null, start: 0, meta: {}, tool };
  return turnSteps(i18n.t.bind(i18n), turn, {})?.label;
}

it('the folded steps count the pictures that went into the note, not those he cancelled', () => {
  expect(label('The user pressed Insert: the picture is in trips/plan.md.', 'Error: the user did not want this picture in the note.')).toBe('Inserted 1 picture · Offered 1 picture');
  expect(label('Error: the user did not want this picture in the note.')).toBe('Offered 1 picture');
});
