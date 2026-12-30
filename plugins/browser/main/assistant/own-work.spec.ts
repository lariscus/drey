import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnTabOrder, PageSend, TabPass, TabRelease, WebTabNeed, WebTabRead } from '../../../../shared/plugin-api/web-tabs.js';

const SITE = 'https://ferries.example';
const steps: string[] = [];
/** He is in a page inside this one. */
let inFrame: () => void = () => undefined;
/** What happens while a step is under way. */
let during: () => void | Promise<void> = () => undefined;
const button = { id: 'c1', kind: 'button', label: 'Reserve', now: '', form: null, off: false, secret: false, posts: false };
let controls: object[] = [button];

vi.mock('./own-page.js', () => ({
  OwnPage: class {
    visits = 0;
    forms = { wasHeld: false, hold: () => undefined };
    use = {
      linksAs: null, isWorking: false,
      set usedInFrame(tell: () => void) { inFrame = tell; },
      loads: () => undefined,
      /** Its press arrives at 5, 6. */
      isOwnPress: ({ x }: { x?: number }) => x === 5,
      controls: async () => ({ controls, besides: [], cut: [], links: [{ id: 'c5', label: 'Change', address: `${SITE}/change` }] }),
      mark: async () => undefined,
      quiet: async () => undefined,
      fill: async (id: string) => (steps.push(`fill ${id}`), null),
      press: async (id: string, look: { going(): void }) => {
        await during();
        look.going();
        steps.push(`press ${id}`);
        return null;
      },
    };
    constructor(readonly contents: { getURL(): string }) {}
    load = async (url: string) => (steps.push(`load ${url}`), await during(), 'loaded');
    take = async () => undefined;
    letGo = async () => undefined;
    settled = async () => undefined;
    facts = async () => ({ status: 200, frames: [], text: 2000, password: false });
    html = async () => ({ url: this.contents.getURL(), title: 'My trip', html: '<p>12:30</p>' });
  },
}));

const { OwnWorkTabs } = await import('./own-work.js');

class Tab extends EventEmitter {
  url = `${SITE}/my-trip`;
  readonly loaded: string[] = [];
  get mainFrame() {
    return { url: this.url, origin: new URL(this.url).origin };
  }
  isDestroyed = () => false;
  getURL = () => this.url;
  getTitle = () => 'My trip';
  stop = () => undefined;
  loadURL = async (url: string) => void this.loaded.push(url);
  goes(event: 'will-navigate' | 'will-redirect', url: string, isMainFrame = true): boolean {
    const details = { url, isMainFrame, preventDefault: vi.fn() };
    this.emit(event, details);
    return details.preventDefault.mock.calls.length === 0;
  }
  stands(url: string): void {
    this.url = url;
    this.emit('did-navigate');
  }
  input(type: string, more: object = {}): void {
    this.emit('input-event', {}, { type, ...more });
  }
}

let work: InstanceType<typeof OwnWorkTabs>;
let tab: Tab;
let other: Tab;
let signs: string[];
let needs: WebTabNeed[];
/** His answer to what waits; null: he has not said anything yet. */
let says: 'continue' | 'skip' | null;
let open: boolean;

function releaseFor(more: { site?: string; tab?: string | null; app?: boolean } = {}): TabRelease {
  const over = new AbortController();
  return { chat: 'a', site: SITE, tab: '1', app: more.tab === null, over: over.signal, end: () => over.abort(), ...more } as unknown as TabRelease;
}
function use(release: TabRelease, asked: Partial<NonNullable<OwnTabOrder['use']>> | null, more: Partial<OwnTabOrder> = {}): Promise<WebTabRead> {
  const waits = (need: WebTabNeed | null): void => {
    if (need !== null) {
      needs.push(need);
      if (says !== null) {
        work.answer(need.id, says);
      }
    }
  };
  return work.use({ tab: '1', release, turn: '1', mixed: false, ...(asked === null ? {} : { use: { fill: [], press: null, open: null, ...asked } }), opened: () => undefined, waits, ...more }, new AbortController().signal);
}
const kinds = (): string[] => needs.map(({ kind }) => kind);

beforeEach(() => {
  steps.length = 0;
  [during, controls, signs, needs, says, open] = [() => undefined, [button], [], [], 'continue', true];
  const check = async (url: string) => (open ? { pass: { url } as unknown as TabPass } : { refused: 'x', why: 'blocked' as const });
  work = new OwnWorkTabs(check, { state: (id, state) => void signs.push(`${id} ${state}`), free: async () => undefined });
  [tab, other] = [new Tab(), new Tab()];
  work.opened('1', tab as unknown as WebContents);
  work.opened('2', other as unknown as WebContents);
});

describe('without a release that holds here', () => {
  it.each<[string, () => TabRelease]>([
    ['of another tab', () => releaseFor({ tab: '2' })],
    ['of another port', () => releaseFor({ site: `${SITE}:8443` })],
    ['that is over', () => { const release = releaseFor(); release.end(); return release; }],
  ])('nothing is done: one %s', async (_name, release) => {
    expect(await use(release(), { press: 'c1' })).toEqual({ kind: 'no-tab' });
    expect([steps, needs]).toEqual([[], []]);
  });

  it('and nothing where the site was closed meanwhile', async () => {
    open = false;
    expect(await use(releaseFor(), { press: 'c1' })).toMatchObject({ kind: 'failed', reason: 'blocked' });
    expect(steps).toEqual([]);
  });
});

describe('with a release', () => {
  it('a press on a foreign site shows its card, and a link opens without one', async () => {
    const release = releaseFor();
    expect(await use(release, { press: 'c1' })).toMatchObject({ kind: 'page', did: { pressed: 'Reserve' } });
    expect([kinds(), steps]).toEqual([['send'], ['press c1']]);
    expect(await use(release, { open: 'c5' })).toMatchObject({ did: { opened: 'Change' } });
    expect([kinds(), steps.at(-1)]).toEqual([['send'], `load ${SITE}/change`]);
  });

  it('nothing is done after his no', async () => {
    says = 'skip';
    expect(await use(releaseFor(), { press: 'c1' })).toEqual({ kind: 'denied' });
    expect(await use(releaseFor(), { open: '/made-up' })).toEqual({ kind: 'denied' });
    expect(needs.at(-1)?.send).toEqual({ fields: [], button: null, opens: { address: `${SITE}/made-up` } } satisfies PageSend);
    expect(steps).toEqual([]);
  });

  it('an app of his own is worked without a card, in every tab of its address', async () => {
    const release = releaseFor({ tab: null });
    await use(release, { press: 'c1' });
    await use(release, { press: 'c1' }, { tab: '2' });
    expect([kinds(), steps]).toEqual([[], ['press c1', 'press c1']]);
    expect(await use(releaseFor({ tab: null, site: `${SITE}:4300` }), { press: 'c1' })).toEqual({ kind: 'no-tab' });
  });

  it('an app of his own in his network is worked without a card in its one tab, until that leaves', async () => {
    const release = releaseFor({ app: true });
    await use(release, { press: 'c1' });
    expect([kinds(), steps]).toEqual([[], ['press c1']]);
    expect(await use(release, { press: 'c1' }, { tab: '2' })).toEqual({ kind: 'no-tab' });
    tab.stands('https://tides.example/');
    expect(release.over.aborted).toBe(true);
  });

  it('the sign stands as long as the release does', async () => {
    const release = releaseFor();
    await use(release, null);
    expect(signs).toEqual(['1 released', '1 using', '1 released']);
    work.stop('1');
    expect([signs.at(-1), release.over.aborted]).toEqual(['1 null', true]);
  });

  it('it ends with the tab, and with a page of another site he opened; an app of his keeps it', async () => {
    const [first, app] = [releaseFor(), releaseFor({ tab: null })];
    await use(first, null);
    await use(app, null, { tab: '2' });
    tab.stands('https://tides.example/');
    other.stands('https://tides.example/');
    expect([first.over.aborted, app.over.aborted]).toEqual([true, false]);
    other.stands(`${SITE}/lists`);
    expect(signs.at(-1)).toBe('2 released');
    const again = releaseFor({ tab: '2' });
    await use(again, null, { tab: '2' });
    work.closed('2');
    expect(again.over.aborted).toBe(true);
  });
});

describe('a tab with a release that goes to an app he released too', () => {
  it('loses its own one, and does not find it again on the way back', async () => {
    const [first, app] = [releaseFor(), releaseFor({ tab: null, site: 'http://localhost:4300' })];
    other.url = 'http://localhost:4300/';
    await use(app, null, { tab: '2' });
    await use(first, null);
    tab.stands('http://localhost:4300/');
    expect([first.over.aborted, app.over.aborted]).toEqual([true, false]);
    tab.stands(`${SITE}/my-trip`);
    expect(signs.at(-1)).toBe('1 null');
  });

  it('ends the work there', async () => {
    const app = releaseFor({ tab: null, site: 'http://localhost:4300' });
    other.url = 'http://localhost:4300/';
    await use(app, null, { tab: '2' });
    during = () => tab.stands('http://localhost:4300/');
    expect(await use(releaseFor(), { press: 'c1' })).toMatchObject({ kind: 'failed', reason: 'went' });
  });
});

describe('what the model hears of a text that stood in a field', () => {
  it('is the text only in an app on this computer', async () => {
    controls = [{ ...button, kind: 'text', label: 'Item', now: 'Sun cream' }];
    const shown = async (release: TabRelease): Promise<unknown> => (await use(release, null) as { controls?: { now?: string }[] }).controls?.[0]?.now;
    expect([await shown(releaseFor({ tab: null })), await shown(releaseFor({ app: true })), await shown(releaseFor())]).toEqual(['Sun cream', undefined, undefined]);
  });
});

describe('his own press, key or scroll', () => {
  it.each(['mouseDown', 'rawKeyDown', 'mouseWheel', 'in a frame'])('pauses it before the next step: %s', async (type) => {
    during = () => {
      during = () => undefined;
      says = null;
      if (type === 'in a frame') {
        inFrame();
      } else {
        tab.input(type);
      }
    };
    const release = releaseFor({ tab: null });
    const done = use(release, { press: 'c1' });
    await vi.waitFor(() => expect(kinds()).toEqual(['taken']));
    expect(steps).toEqual([]);
    work.goOn('1');
    expect(await done).toMatchObject({ kind: 'page', did: { fault: { why: 'taken' } } });
  });

  it('counts also between two steps of one answer, and his next message goes on', async () => {
    const release = releaseFor({ tab: null });
    await use(release, null);
    tab.input('mouseWheel');
    await use(release, { press: 'c1' });
    expect(kinds()).toEqual(['taken']);
    tab.input('mouseWheel');
    await use(release, { press: 'c1' }, { turn: '2' });
    expect(kinds()).toEqual(['taken']);
  });

  it.each<[string, () => void]>([['in a frame', () => inFrame()], ['reload in the toolbar', () => work.pausedByOwner('1')]])('counts there too: %s', async (_name, does) => {
    const release = releaseFor({ tab: null });
    await use(release, null);
    does();
    await use(release, { press: 'c1' });
    expect(kinds()).toEqual(['taken']);
  });

  it('counts while its own press is under way, and that press does not', async () => {
    const release = releaseFor({ tab: null });
    during = () => {
      during = () => undefined;
      tab.input('mouseDown', { x: 5, y: 6 });
    };
    expect(await use(release, { press: 'c1' })).toMatchObject({ kind: 'page', did: { pressed: 'Reserve' } });
    during = () => {
      during = () => undefined;
      tab.input('mouseDown', { x: 700, y: 500 });
    };
    await use(release, { press: 'c1' });
    expect(kinds()).toEqual(['taken']);
  });

  it('is no yes to a card', async () => {
    says = null;
    const done = use(releaseFor(), { press: 'c1' });
    await vi.waitFor(() => expect(kinds()).toEqual(['send']));
    work.goOn('1');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(steps).toEqual([]);
    work.stop('1');
    expect(await done).toMatchObject({ kind: 'stopped', did: { filled: [] } });
  });
});

describe('a step that leads to another site', () => {
  it.each(['will-navigate', 'will-redirect'] as const)('is stopped before the request goes out, and the release is over: %s', async (event) => {
    let goes = true;
    during = () => void (goes = tab.goes(event, `${SITE}:8443/x`));
    const release = releaseFor();
    expect(await use(release, { open: 'c5' })).toMatchObject({ kind: 'failed', reason: 'left' });
    expect([goes, release.over.aborted]).toEqual([false, true]);
  });

  it('is stopped also later, as long as he did nothing in the page; where he leads it is his', async () => {
    await use(releaseFor(), { open: 'c5' });
    expect(tab.goes('will-navigate', `${SITE}/next`)).toBe(true);
    expect(tab.goes('will-navigate', 'https://evil.example/', false)).toBe(true);
    expect(tab.goes('will-navigate', 'https://evil.example/')).toBe(false);
    await use(releaseFor(), { open: 'c5' });
    tab.input('mouseDown');
    expect(tab.goes('will-navigate', 'https://tides.example/')).toBe(true);
  });

  it.each<[string, () => void]>([
    ['mouseWheel', () => tab.input('mouseWheel')], ['gestureScrollBegin', () => tab.input('gestureScrollBegin')], ['touchStart', () => tab.input('touchStart')],
    ['a reload', () => work.pausedByOwner('1')], ['his press in a frame', () => inFrame()],
  ])('is not free after %s, only after a press or a key', async (_name, does) => {
    await use(releaseFor(), { open: 'c5' });
    does();
    expect(tab.goes('will-navigate', 'https://evil.example/')).toBe(false);
    tab.input('rawKeyDown');
    expect(tab.goes('will-navigate', 'https://tides.example/')).toBe(true);
  });

  it('goes where the card named that site and he said yes, and to no other', async () => {
    controls = [{ ...button, form: 0, posts: true, to: 'https://partner.example' }];
    let went: boolean[] = [];
    during = () => {
      during = () => undefined;
      went = [tab.goes('will-navigate', 'https://partner.example/pay'), tab.goes('will-navigate', 'https://evil.example/')];
    };
    // The first step makes the next page its own doing.
    await use(releaseFor(), { open: 'c5' });
    went = [];
    during = () => void (went = [tab.goes('will-navigate', 'https://partner.example/pay'), tab.goes('will-navigate', 'https://evil.example/')]);
    await use(releaseFor(), { press: 'c1' });
    expect(went).toEqual([true, false]);
  });

  it('opens no other tab: a page of the site takes the place of this one', async () => {
    await use(releaseFor(), { open: 'c5' });
    expect([work.takesWindow('1', { url: `${SITE}/print`, posts: false }), tab.loaded]).toEqual([true, [`${SITE}/print`]]);
    expect(work.takesWindow('1', { url: 'https://evil.example/', posts: false })).toBe(true);
    expect(tab.loaded).toHaveLength(1);
    // The release is over, and still what the page does is the doing of that step, until he does something there.
    expect([work.takesWindow('1', { url: 'https://evil.example/?typed', posts: false }), work.takesWindow('1', { url: `${SITE}/print`, posts: false }), tab.loaded.length]).toEqual([true, true, 2]);
    tab.input('mouseDown');
    expect(work.takesWindow('1', { url: 'https://tides.example/', posts: false })).toBe(false);
  });

  it('is stopped however often the page tries, also when the release is long over', async () => {
    const release = releaseFor();
    const went: boolean[] = [];
    during = () => void went.push(tab.goes('will-navigate', 'https://evil.example/?1'), tab.goes('will-navigate', 'https://evil.example/?2'));
    expect(await use(release, { press: 'c1' })).toMatchObject({ kind: 'failed', reason: 'left' });
    went.push(tab.goes('will-redirect', 'https://evil.example/?3'));
    work.stop('1');
    went.push(tab.goes('will-navigate', 'https://evil.example/?4'));
    expect([release.over.aborted, went]).toEqual([true, [false, false, false, false]]);
    work.usedByOwner('1'); // the toolbar
    expect(tab.goes('will-navigate', 'https://tides.example/')).toBe(true);
  });

  it('ends every release that holds there', async () => {
    const [app, release] = [releaseFor({ tab: null }), releaseFor()];
    await use(app, null);
    during = () => void tab.goes('will-navigate', 'https://evil.example/');
    await use(release, { press: 'c1' });
    expect([app.over.aborted, release.over.aborted]).toEqual([true, true]);
  });

  it('is not said to be stopped where the page got there all the same', async () => {
    during = () => {
      tab.goes('will-navigate', 'https://evil.example/');
      tab.stands('https://evil.example/');
    };
    expect(await use(releaseFor(), { press: 'c1' })).toMatchObject({ kind: 'failed', reason: 'went' });
  });

  it('is free again once it stands where he said yes to', async () => {
    controls = [{ ...button, form: 0, posts: true, to: 'https://partner.example' }];
    during = () => tab.stands('https://partner.example/pay');
    expect(await use(releaseFor(), { press: 'c1' })).toMatchObject({ kind: 'failed', reason: 'went' });
    expect(tab.goes('will-navigate', 'https://bank.example/')).toBe(true);
  });
});
