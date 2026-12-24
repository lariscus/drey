import { describe, expect, it } from 'vitest';
import { LiveGit } from './live-git.mjs';
import { GATE_LOG_FORMAT, gatedHeads, mergeTitles, pickOffer, TICKET_LOG_FORMAT, ticketsOfLog } from './live-offer.mjs';

const R = '\x1e';
const F = '\x1f';

/** req-1012: the offer is the newest gated head ahead of the current build that was not rejected. */
describe('gated heads', () => {
  const log = [
    `8e183d7ec${F}chore(gate): green on 1effde757${R}`,
    `aaaa00000${F}Merge ui-doc-split${R}`,
    `8da1d7076${F}chore(gate): green on f23975b54${R}`,
    `2bc624216${F}chore(gate): green on 1104b2d51${R}`,
  ].join('\n');

  it('reads the note commits newest first, with the head they name', () => {
    expect(GATE_LOG_FORMAT).toContain('%s');
    expect(gatedHeads(log)).toEqual([
      { head: '1effde757', note: '8e183d7ec', milestones: [] },
      { head: 'f23975b54', note: '8da1d7076', milestones: [] },
      { head: '1104b2d51', note: '2bc624216', milestones: [] },
    ]);
  });

  it('offers the newest one ahead of current, skipping a rejected head and stopping at the first that is not ahead', () => {
    const heads = gatedHeads(log);
    const ahead = new Set(['1effde757', 'f23975b54']);
    expect(pickOffer(heads, { current: '1104b2d51', rejected: [], isAhead: (h) => ahead.has(h) })?.head).toBe('1effde757');
    expect(pickOffer(heads, { current: '1104b2d51', rejected: ['1effde757'], isAhead: (h) => ahead.has(h) })?.head).toBe('f23975b54');
    expect(pickOffer(heads, { current: '1effde757', rejected: [], isAhead: () => false })).toBeNull();
    expect(pickOffer(heads, { current: '1effde757aa', rejected: [], isAhead: () => true })).toBeNull();
  });
});

describe('merge titles', () => {
  it('drops the branch of a merge subject and keeps any other', () => {
    expect(mergeTitles('Merge a: the toolbar\r\nMerge t/T-0012 (T-0012)\n\n')).toEqual(['the toolbar', 'Merge t/T-0012 (T-0012)']);
  });
});

describe('the tickets of a build', () => {
  it('collects the ids of the Ticket trailers and the crew merge subjects, once each, in order', () => {
    expect(TICKET_LOG_FORMAT).toContain('trailers:key=Ticket');
    const log = [
      `${F}Merge t/T-0012 (T-0012) — the owner's sign-off${F}T-0012${R}`,
      `${F}fix the toolbar${F}T-0012${R}`,
      `${F}Merge t/T-0007-p2 (T-0007-p2) into t/T-0007 — part of T-0007, merged back${F}T-0007-p2${R}`,
      `${F}Merge branch 'claude/x' into main (req-890, milestone 782)${F}${R}`,
      `${F}Milestone 950: ids${F}${R}`,
    ].join('\n');
    expect(ticketsOfLog(log)).toEqual(['T-0012', 'T-0007-p2']);
  });

  it('a build merged by a coordinating session has no ticket', () => {
    expect(ticketsOfLog(`${F}Merge ui-doc-split (req-1010)${F}${R}`)).toEqual([]);
  });
});

/** Fix round item 10: when the newest gated head went another way, the app says so instead of offering nothing. */
describe('an offer withheld', () => {
  const log = `9999aaaaa${F}chore(gate): green on 1111bbbbb${R}`;
  const repo = (ancestors) => {
    const git = new LiveGit('E:/none', async (args) => {
      if (args[0] === 'log') {
        return log;
      }
      if (args[0] === 'merge-base') {
        return ancestors.includes(`${args[2]}>${args[3]}`) ? '' : Promise.reject(new Error('not an ancestor'));
      }
      return '';
    });
    return git;
  };
  const state = (current) => ({ current, rejected: [], source: { branch: 'main' } });

  it('names the newest gated head that does not contain the current build', async () => {
    expect(await repo([]).offerOrDiverged(state('2222ccccc'))).toEqual({ offer: null, diverged: '1111bbbbb' });
  });

  it('offers it when it is ahead, and is silent when it is merely behind', async () => {
    expect((await repo(['2222ccccc>1111bbbbb']).offerOrDiverged(state('2222ccccc'))).offer).toMatchObject({ head: '1111bbbbb' });
    expect(await repo(['1111bbbbb>2222ccccc']).offerOrDiverged(state('2222ccccc'))).toEqual({ offer: null, diverged: null });
  });
});
