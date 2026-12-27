/**
 * The Assistant reads one page in one tab: load, wait until the page has built itself, look whether it needs the owner,
 * take the text. While it waits for him nothing of Drey is attached to the page. A press or a key of his in the page
 * stops the work at once, until he says that it goes on.
 */
import { randomUUID } from 'node:crypto';
import type { ClosedReason, PageControl, PageDid, PageSend, SitePass, WebTabAnswer, WebTabNeed, WebTabNeedKind, WebTabOrder, WebTabRead, WebTabUse } from '../../../../shared/plugin-api/web-tabs.js';
import type { Control } from '../../shared/controls.js';
import { unless } from '../unless.js';
import { needOf } from './needs-you.js';
import type { Loaded, TabPage } from './tab-page.js';
import { useControls } from './using.js';

export type ReadingState = 'reading' | 'waiting' | 'asking';
/** How a reading ends before the page is read. `cancelled`: the answer in the chat was stopped. */
export type ReadingEnd = 'stopped' | 'closed' | 'cancelled' | { readonly failed: string };

export interface ReadingPorts {
  /** `awaited`: it waits before this page is loaded, so the tab shows nothing of it yet. */
  state(state: ReadingState, awaited?: string): void;
  /** Once nobody points at an element in this tab any more. */
  free(): Promise<void>;
  /** Why the site is closed by now, or null. */
  closed(address: string): Promise<ClosedReason | null>;
  /** Whether he may be signed in there. */
  isHis(address: string): Promise<boolean>;
  /** Whether he may be signed in there, and this conversation has not asked him yet (`used-sites.ts`). */
  mustAsk(address: string): Promise<boolean>;
  allow(address: string): Promise<void>;
  /** He pressed Continue where this page stands. */
  used(address: string): Promise<void>;
}

class Ended extends Error {
  constructor(readonly how: ReadingEnd) {
    super('ended');
  }
}
class Taken extends Error {}

type PageOf = Pick<TabPage, 'load' | 'settled' | 'facts' | 'html' | 'take' | 'letGo' | 'visits' | 'contents' | 'use' | 'forms'>;

export class Reading {
  private readonly over = new AbortController();
  private taken = new AbortController();
  private open: { readonly need: WebTabNeed; readonly answer: (answer: WebTabAnswer) => void } | null = null;

  constructor(
    private readonly page: PageOf,
    private readonly order: WebTabOrder,
    private readonly ports: ReadingPorts,
  ) {}

  /** The need that waits, for the card and the toolbar. */
  get need(): WebTabNeed | null {
    return this.open?.need ?? null;
  }

  answer(answer: WebTabAnswer): boolean {
    const open = this.open;
    this.open = null;
    open?.answer(answer);
    return open !== null;
  }

  end(how: ReadingEnd): void {
    this.over.abort(new Ended(how));
  }

  /** The owner uses the page himself: only while the Assistant works there does that change anything. */
  takeOver(): void {
    if (this.open === null) {
      this.taken.abort(new Taken());
      this.page.forms.hold(false); // what he sends himself goes out
    }
  }

  /** Rejects only when the answer in the chat was stopped. */
  async run(): Promise<WebTabRead> {
    this.ports.state('reading');
    try {
      return await this.read(this.order.pass);
    } catch (error) {
      if (!(error instanceof Ended)) {
        return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
      }
      const { how } = error;
      if (how === 'cancelled') {
        this.page.contents.stop();
        throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      }
      if (how === 'stopped') {
        this.page.contents.stop();
      }
      return typeof how === 'string' ? { kind: how } : { kind: 'failed', reason: how.failed };
    } finally {
      this.open = null;
      this.order.waits(null);
      await this.page.letGo();
    }
  }

  private async read(pass: SitePass | null): Promise<WebTabRead> {
    await this.until(this.ports.free());
    const { use } = this.order;
    let need: WebTabNeedKind | null = pass === null && use === undefined ? 'asked' : null;
    const did: PageDid | undefined = use === undefined ? undefined : { filled: [] };
    if (pass !== null) {
      this.order.opened({ url: pass.url, title: '' }); // a page can take half a minute to load
      if ((await this.until(this.ports.mustAsk(pass.url))) && (await this.mayUse(pass.url, pass.url)) === 'skip') {
        return { kind: 'skipped' };
      }
      const arrived = await this.arrive(pass.url);
      if (typeof arrived === 'object') {
        return arrived;
      }
      need = arrived === 'taken' ? 'taken' : null;
    }
    this.order.opened({ url: this.page.contents.getURL(), title: this.page.contents.getTitle() });
    if (use !== undefined && did !== undefined) {
      const used = await this.work(use, did);
      if (typeof used === 'object') {
        return used;
      }
      need = used === 'taken' ? 'taken' : null;
    }
    for (;;) {
      const read = need === null ? await this.untilTaken(this.look()).catch(takenOnly) : need;
      if (typeof read === 'object' && !(await this.until(this.ports.mustAsk(read.url)))) {
        return did === undefined ? read : { ...read, did };
      }
      // An address can lead to a site he is signed in to: its text goes nowhere before he said so.
      if ((await (typeof read === 'object' ? this.mayUse(read.url) : this.goneOn(read))) === 'skip') {
        return { kind: 'skipped' };
      }
      need = null;
    }
  }

  /** Types and presses in the page that stands there. */
  private async work(order: WebTabUse, did: PageDid): Promise<'done' | 'taken' | WebTabRead> {
    const { contents } = this.page;
    if ((await this.until(this.ports.mustAsk(contents.getURL()))) && (await this.mayUse(contents.getURL())) === 'skip') {
      return { kind: 'skipped' };
    }
    const open = async (): Promise<void> => {
      const closed = await this.ports.closed(contents.getURL());
      if (closed !== null) {
        throw new Error(closed);
      }
    };
    const ask = async (send: PageSend): Promise<boolean> => (await this.wait('send', { send })) === 'continue';
    const { signal } = this.taken;
    const going = (): void => {
      signal.throwIfAborted();
      this.over.signal.throwIfAborted();
    };
    const use = (await this.until(this.ports.isHis(contents.getURL()))) ? { ...order, free: null } : order;
    const worked = await this.untilTaken(useControls(use, did, { page: this.page, open, ask, going })).catch(takenOnly);
    if (worked === 'taken') {
      did.fault = { why: 'taken' };
    }
    return worked === false ? { kind: 'denied' } : worked === 'taken' ? 'taken' : 'done';
  }

  /** The asked page stands there, or how it ended. While he used the page before it, it did not come: then it is loaded after. */
  private async arrive(address: string): Promise<'here' | 'taken' | WebTabRead> {
    for (;;) {
      const visits = this.page.visits;
      const loaded = await this.untilTaken(this.page.load(address)).catch(takenOnly);
      if (loaded !== 'taken') {
        const failed = await this.failureOf(loaded);
        return failed === null ? 'here' : { kind: 'failed', reason: failed };
      }
      if (visits !== this.page.visits) {
        return 'taken';
      }
      if ((await this.goneOn('taken')) === 'skip') {
        return { kind: 'skipped' };
      }
      if (visits !== this.page.visits) {
        return 'here';
      }
    }
  }

  /** A page that is still loading after its time is read as far as it came; with nothing on it, it did not load. */
  private async failureOf(loaded: Loaded): Promise<string | null> {
    if (typeof loaded === 'object') {
      return loaded.failed;
    }
    return loaded === 'late' && (await this.until(this.page.facts()).catch(() => ({ text: 0 }))).text === 0 ? 'late' : null;
  }

  /** The page, or why it needs him. */
  private async look(): Promise<Extract<WebTabRead, { kind: 'page' }> | WebTabNeedKind> {
    await this.page.take();
    await this.page.settled();
    const need = needOf(await this.page.facts());
    if (need !== null) {
      return need;
    }
    const page = { kind: 'page' as const, ...(await this.page.html()) };
    return this.order.controls === true ? { ...page, controls: (await this.page.use.controls()).controls.map(shownControl) } : page;
  }

  private async mayUse(address: string, awaited?: string): Promise<WebTabAnswer> {
    const answer = await this.wait('signed-in', { awaited });
    if (answer === 'continue') {
      await this.ports.allow(address);
    }
    return answer;
  }

  /** What the page asked of him he did there, perhaps a sign-in that led him elsewhere. */
  private async goneOn(kind: WebTabNeedKind): Promise<WebTabAnswer> {
    const before = this.page.contents.getURL();
    const visits = this.page.visits;
    const answer = await this.wait(kind);
    if (answer === 'continue') {
      await this.ports.used(before);
      await this.ports.used(this.page.contents.getURL());
      if (kind === 'refused' && visits === this.page.visits) {
        await this.untilTaken(this.page.load(null)).catch(takenOnly); // the same refusal still stands there: ask the site again
      }
    }
    return answer;
  }

  private async wait(kind: WebTabNeedKind, { awaited, send }: { readonly awaited?: string; readonly send?: PageSend } = {}): Promise<WebTabAnswer> {
    await this.page.letGo();
    const need: WebTabNeed = { id: randomUUID(), kind, ...(send === undefined ? {} : { send }) };
    const answered = new Promise<WebTabAnswer>((resolve) => (this.open = { need, answer: resolve }));
    this.ports.state(send === undefined ? 'waiting' : 'asking', awaited);
    this.order.waits(need);
    const answer = await this.until(answered);
    if (this.taken.signal.aborted) {
      this.taken = new AbortController();
    }
    this.order.waits(null);
    this.ports.state('reading');
    return answer;
  }

  private until<T>(work: Promise<T>): Promise<T> {
    return unless(work, this.over.signal);
  }

  private untilTaken<T>(work: Promise<T>): Promise<T> {
    return unless(unless(work, this.taken.signal), this.over.signal);
  }
}

/** For a model: what stands in a field for text can be the owner's. */
function shownControl({ id, kind, label, now, options, off, secret }: Control): PageControl {
  const told = kind !== 'text' && kind !== 'search' && kind !== 'button' && !secret;
  return { id, kind, label, ...(told ? { now } : {}), ...(options === undefined ? {} : { options }), ...(off || secret ? { off: true as const } : {}) };
}

function takenOnly(error: unknown): 'taken' {
  if (error instanceof Taken) {
    return 'taken';
  }
  throw error;
}
