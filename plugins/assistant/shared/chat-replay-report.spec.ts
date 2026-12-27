import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn, ChatToolEntry } from './chat-note';
import { judgeReplay, type ReadJudge } from '../main/replay-access';
import { buildReplayMessages } from './chat-replay';

/** ADR-0141: what a later model hears of a report the owner filed. */
const turn = (role: ChatNoteTurn['role'], text: string, tool: ChatToolEntry[] = []): ChatNoteTurn => ({ role, at: null, meta: {}, text, attachments: [], tool, context: [], contextStatus: null, start: 0 });
const turns = [turn('user', 'Write it.'), turn('assistant', 'In short.', [{ kind: 'report', id: 'r', vault: 'v', path: 'journal/Divorce.md', state: 'filed' }])];
const judge: ReadJudge = async (path, { mayReadPrivate }) => ({ closed: path.startsWith('journal/') && !mayReadPrivate ? 'closed' : null, private: path.startsWith('journal/') });

describe('a filed report in the replay', () => {
  it('names its place only to a reader who may read there, and binds nothing', async () => {
    const heard = async (mayReadPrivate: boolean): Promise<string> => {
      const held = await judgeReplay(turns, judge, { activeVaultId: 'v', mayReadPrivate });
      expect(held.private).toBe(false);
      return JSON.stringify((await buildReplayMessages(turns, async () => null as never, { filedOpen: held.filedOpen })).messages);
    };
    expect(await heard(true)).toContain('journal/Divorce.md');
    expect(await heard(false)).not.toMatch(/journal|Divorce/);
    expect(await heard(false)).toContain('filed this as a note');
  });

  it('is not named where nobody judged it', async () => {
    expect(JSON.stringify((await buildReplayMessages(turns, async () => null as never)).messages)).not.toContain('Divorce');
  });
});
