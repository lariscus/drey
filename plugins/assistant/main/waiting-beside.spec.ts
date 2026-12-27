import { describe, expect, it } from 'vitest';
import type { ReadVerdict } from './replay-access';
import { waitingBeside } from './waiting-beside';

const NOTE = { path: 'plan.md', body: 'Text.\n', vaultId: 'v' };

async function told(verdict: Partial<ReadVerdict>, note: typeof NOTE | null = NOTE, waiting: string | null = '[1 proposal waits]') {
  const record: string[] = [];
  const text = await waitingBeside({ waitingProposals: async () => waiting }, note, {
    judge: async ({ path }) => (record.push(`judged ${path}`), { closed: null, private: false, ...verdict }),
    notePrivate: async () => void record.push('private'),
    noteForeign: async (sources) => void record.push(...sources),
  });
  return { text, record };
}

describe('waitingBeside', () => {
  it('names the note and what waits beside it', async () => {
    expect((await told({})).text).toBe('\n\n`plan.md`: [1 proposal waits]');
  });

  it('says nothing of a comment file that is closed to this reader', async () => {
    expect((await told({ closed: 'private' })).text).toBe('');
  });

  it('records a private comment file and one with text from others before the model hears of it', async () => {
    expect((await told({ private: true, foreign: 'Notes/mail' })).record).toEqual(['judged plan.md.review.yaml', 'private', 'Notes/mail']);
  });

  it('asks nothing where nothing waits, or no note is attached', async () => {
    expect(await told({}, NOTE, null)).toEqual({ text: '', record: [] });
    expect(await told({}, null)).toEqual({ text: '', record: [] });
  });
});
