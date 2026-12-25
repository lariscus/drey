import { describe, expect, it } from 'vitest';
import type { ProjectState, ReadingResult } from '../shared/messages';
import type { Requests } from './requests';
import { Session } from './session';

const A = { root: 'C:/a', name: 'a' };
const B = { root: 'C:/b', name: 'b' };

/** A main side whose readings end only when somebody ends them; `stop` ends the one that runs. */
function mainSide(): { readonly requests: Requests; readonly end: (result: ReadingResult) => void; readonly asked: string[] } {
  const asked: string[] = [];
  const read = new Set<string>();
  let running: { readonly root: string; readonly answer: (result: ReadingResult) => void } | null = null;
  const end = (result: ReadingResult): void => {
    if (running !== null && result.read) {
      read.add(running.root);
    }
    running?.answer(result);
    running = null;
  };
  const requests = {
    projects: async () => [A, B],
    state: async (root: string): Promise<ProjectState> => ({ head: 'c1', hasCode: true, files: 3, took: null, read: read.has(root) ? { commit: 'c1', at: '', gaps: [] } : null }),
    read: (root: string) => (asked.push(root), new Promise<ReadingResult>((answer) => (running = { root, answer }))),
    stop: async () => end({ read: false, why: 'stopped' }),
    look: async () => null,
  };
  return { requests: requests as unknown as Requests, end, asked };
}

const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

describe('a project that is chosen while the code of another is read', () => {
  it.each([
    ['choose', (session: Session) => session.choose(B)],
    ['showChange', (session: Session) => session.showChange(B, 'a change')],
  ])('is read in its turn, by %s', async (_, turn) => {
    const { requests, end, asked } = mainSide();
    const session = new Session(requests, () => undefined);
    void session.open();
    await settled();
    expect([asked, session.reading !== null]).toEqual([[A.root], true]);

    void turn(session);
    await settled();
    end({ read: true });
    await settled();
    expect(asked).toEqual([A.root, B.root]);
    expect([session.project, session.state?.read?.commit, session.reading, session.unread]).toEqual([B, 'c1', null, null]);
  });
});
