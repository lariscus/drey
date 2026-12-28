import { describe, expect, it } from 'vitest';
import { judgeReplay, type ReadJudge } from '../main/replay-access';
import type { ChatCardEntry, ChatNoteTurn, ChatToolEntry } from './chat-note';
import { buildReplayMessages } from './chat-replay';

/** ADR-0204: what a later model hears of a call that waited for the owner's click. */
const card = (more: Partial<ChatCardEntry>): ChatCardEntry => ({ kind: 'card', ask: { id: 'a', ability: 'demo', source: 'Demo', tool: 'plant', args: {}, title: 'Plant', does: 'changes', workspaceId: null, foreign: [] }, state: 'open', ...more });
const turn = (role: ChatNoteTurn['role'], text: string, tool: ChatToolEntry[] = []): ChatNoteTurn => ({ role, at: null, meta: {}, text, attachments: [], tool, context: [], contextStatus: null, start: 0 });
const judge: ReadJudge = async (path, { mayReadPrivate }) => ({ closed: path.startsWith('journal/') && !mayReadPrivate ? 'closed' : null, private: path.startsWith('journal/') });
const done = { ability: 'demo', title: 'Plant', files: [{ vaultId: 'v', path: 'journal/a.md' }] };

async function heard(tool: ChatToolEntry[], mayReadPrivate = false): Promise<string> {
  const turns = [turn('user', 'Plant it.'), turn('assistant', 'Below.', tool)];
  const held = await judgeReplay(turns, judge, { activeVaultId: 'v', mayReadPrivate });
  return JSON.stringify((await buildReplayMessages(turns, async () => null as never, { stepsClosed: held.stepsClosed })).messages);
}

describe('a card in the replay', () => {
  it('says whether it ran', async () => {
    expect(await heard([card({})])).toContain('it has not run');
    expect(await heard([card({ state: 'declined' })])).toContain('discarded');
    expect(await heard([card({ state: 'unsure' })])).toContain('It may have been done');
    expect(await heard([card({ state: 'running' })])).toContain('It may have been done');
  });

  it('gives its answer only to a reader who may read the files in it', async () => {
    const ran = [card({ state: 'done', answer: 'Dear diary', done })];
    expect(await heard(ran, true)).toContain('Dear diary');
    expect(await heard(ran)).not.toContain('Dear diary');
    expect(await heard([card({ state: 'failed', answer: 'Error: no line in journal/a.md', done: { ...done, files: [] } })])).not.toContain('journal/a.md');
  });

  it('a call that ran is judged by the files its plugin named', async () => {
    const call = (files: typeof done.files): ChatToolEntry[] => [{ kind: 'call', id: 'c', name: 'look', arguments: '{}', done: { ...done, files } }, { kind: 'result', id: 'c', content: 'Dear diary' }];
    expect(await heard(call(done.files))).not.toContain('Dear diary');
    expect(await heard(call([]))).toContain('Dear diary');
  });
});
