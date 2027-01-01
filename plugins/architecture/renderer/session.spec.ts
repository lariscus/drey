import { describe, expect, it } from 'vitest';
import type { FunctionRow, ProjectState, ReadingResult, Wanted } from '../shared/messages';
import type { Requests } from './requests';
import { Session } from './session';

const A = { root: 'C:/a', name: 'a', folders: [] };
const B = { root: 'C:/b', name: 'b', folders: [] };
const row = (id: string, wrong: readonly string[] = []): FunctionRow => ({ id, name: id, sentence: '', open: 0, partly: 0, wrong });

/** A main side whose readings end only when somebody ends them; `stop` ends the one that runs. */
function mainSide(): { readonly requests: Requests; readonly end: (result: ReadingResult) => void; readonly asked: string[]; readonly looked: (string | null)[] } {
  const asked: string[] = [];
  const looked: (string | null)[] = [];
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
    state: async (root: string): Promise<ProjectState> => ({ head: 'c1', hasCode: true, files: 3, took: null, read: read.has(root) ? { commit: 'c1', at: '', gaps: [], notSought: [], edited: [] } : null }),
    functions: async () => ({ system: null, wrong: [], groups: [{ file: 'g', name: 'g', wrong: [], rows: [row('broken', ['a fault']), row('save'), row('open')] }] }),
    read: (root: string) => (asked.push(root), new Promise<ReadingResult>((answer) => (running = { root, answer }))),
    stop: async () => end({ read: false, why: 'stopped' }),
    look: async (_: string, wanted: Wanted, change: string | null) => (looked.push(change), wanted.kind === 'change' ? { kind: 'function', picture: { id: 'open' }, change: null } : null),
  };
  return { requests: requests as unknown as Requests, end, asked, looked };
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

describe('a picture that is still fetched', () => {
  it('does not land in the project that was chosen meanwhile', async () => {
    const { requests, end } = mainSide();
    let answer = (): void => undefined;
    const look = (root: string, wanted: Wanted): Promise<unknown> => (wanted.kind === 'change' ? new Promise((done) => (answer = () => done({ kind: 'function', picture: { id: 'of-a' }, change: null }))) : Promise.resolve({ kind: 'function', picture: { id: root }, change: null }));
    // The new project is asked for its state while the picture of the old one comes in.
    const session = new Session({ ...requests, look, state: async (root: string) => (root === B.root ? (answer(), await settled(), requests.state(root)) : requests.state(root)) } as unknown as Requests, () => undefined);
    void session.open();
    await settled();
    end({ read: true });
    await settled();
    void session.showChange(A, 'a change');
    await settled();
    void session.choose(B);
    await settled();
    await settled();
    expect([session.project, JSON.stringify(session.look)?.includes('of-a') === true, session.wanted]).toEqual([B, false, null]);
  });
});

describe('the functions of a project', () => {
  it('open with the first that has a picture; another one takes its place, and a component leads back to it', async () => {
    const { requests, end } = mainSide();
    const session = new Session(requests, () => undefined);
    void session.open();
    await settled();
    end({ read: true });
    await settled();
    expect(session.row?.id).toBe('save');

    await session.show({ kind: 'function', id: 'open' });
    expect(session.canGoBack).toBe(false);
    await session.show({ kind: 'component', id: 'a.ts::A' });
    expect([session.row, session.firstFunction?.id]).toEqual([null, 'open']);
    await session.back();
    expect(session.row?.id).toBe('open');
  });
});

describe('a change', () => {
  it('is drawn on a function, stays from picture to picture, and gives back what was shown before it', async () => {
    const { requests, end, looked } = mainSide();
    const session = new Session(requests, () => undefined);
    void session.open();
    await settled();
    end({ read: true });
    await settled();
    await session.showChange(A, 'a change', 'a.change.md');
    expect([session.row?.id, session.change?.file]).toEqual(['open', 'a.change.md']);
    await session.show({ kind: 'component', id: 'a.ts::A' });
    expect(looked.at(-1)).toBe('a change');
    expect(session.canGoBack).toBe(true);
    await session.back();
    expect([session.row?.id, session.change?.text]).toEqual(['open', 'a change']);
    expect(session.canGoBack, 'out of the change leads its own button').toBe(false);
    await session.closeChange();
    expect([session.row?.id, session.change, looked.at(-1)]).toEqual(['save', null, null]);
  });
});
