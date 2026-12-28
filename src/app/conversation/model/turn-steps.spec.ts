import { expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../../shared/conversation';
import { createI18n, loadCatalog } from '../../../../shared/i18n';
import { streamSteps, turnSteps } from './turn-steps';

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

it('a change that waits for him, or that he refused, does not say that it happened', () => {
  const t = i18n.t.bind(i18n);
  const running = (state: 'running' | 'done' | 'failed'): unknown[] => {
    const steps = streamSteps(t, { taskId: 'a', text: '', reasoning: '', tools: [{ id: 'c', name: 'vault_delete', argsJson: '{"path":"pond.md"}', state }] });
    return [steps?.tools[0]?.name, steps?.label];
  };
  expect(running('running')).toEqual(['Delete', 'Delete']);
  expect(running('failed')).toEqual(['Delete', 'Delete']);
  expect(running('done')).toEqual(['Deleted', 'Deleted 1 file']);

  const persisted = (name: string, content?: string): unknown[] => {
    const tool = [{ kind: 'call' as const, id: 'c', name, arguments: { path: 'pond.md', from: 'pond.md' } }, ...(content === undefined ? [] : [{ kind: 'result' as const, id: 'c', content }])];
    const steps = turnSteps(t, { role: 'assistant', at: null, text: '', attachments: [], context: [], contextStatus: null, start: 0, meta: {}, tool }, {});
    return [steps?.tools[0]?.name, steps?.tools[0]?.state];
  };
  expect(persisted('vault_delete', 'Error: the user declined the deletion.')).toEqual(['Delete', 'failed']);
  expect(persisted('vault_move')).toEqual(['Move', 'called']);
  expect(persisted('web_fetch', 'Error: the user declined this call.')).toEqual(['Fetch', 'failed']);
  expect(persisted('vault_comment_add', 'Commented.')).toEqual(['Commented on', 'done']);
});
