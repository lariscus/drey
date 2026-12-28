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

it('a call of an ability stands with the words its plugin gave, one that failed as every other', () => {
  const step = (content: string): unknown => {
    const done = { ability: 'demo', title: 'Read the changes', brief: '3 files', files: [] };
    const tool = [{ kind: 'call' as const, id: 'c', name: 'demo_changes', arguments: '{}', done }, { kind: 'result' as const, id: 'c', content }];
    return turnSteps(i18n.t.bind(i18n), { role: 'assistant', at: null, text: '', attachments: [], context: [], contextStatus: null, start: 0, meta: {}, tool }, {})?.tools[0];
  };
  expect(step('For the model.')).toMatchObject({ name: 'Read the changes', result: '3 files', state: 'done' });
  expect(step('Error: no.')).toMatchObject({ state: 'failed' });
});
