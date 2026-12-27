/**
 * The Assistant uses a tab the owner has open himself (ADR-0193): it asks for a release, and with one it works there.
 * What still needs a card, and what his own press stops, is decided where the page is (`plugins/browser`); here is
 * decided whether the tab may be used at all, and what of the page goes on to the model.
 */
import { capText, htmlToMarkdown, isLocalName, isPrivateAddress } from '../../packages/web-tools/src/index';
import type { ToolSpec } from '../../shared/llm';
import type { OwnTab, TabRelease, TabsCheck, WebTabChat, WebTabPage, WebTabRead } from '../../shared/plugin-api/web-tabs';
import { WEB_TAB_USE_TOOL_NAME } from '../../shared/web-tab-tools';
import { EMPTY, type OwnTabs, type OwnTabsAnswer, refused, titleOf } from './own-tabs';
import { controlsWords, didWords, USE_PARAMETERS, useOf } from './page-tools';
import type { ReadTabs } from './read-tabs';
import { oneLine, shownAddress } from './shown-page';
import type { TabReleases } from './tab-releases';
import type { WebTabs } from './web-tabs';

export const OWN_TABS_USE_SPEC: ToolSpec = {
  name: WEB_TAB_USE_TOOL_NAME,
  description:
    'Use a web page the owner has open, where reading it is not enough: open another page of its site, fill in fields, press a button. The first call asks him for a release of ' +
    'the tab; call it then with `tab` and `reason` alone, and the answer lists the page with its fields, buttons and links. Later calls name them as the last answer did, such as c3. ' +
    'Give all fields of a form and its button in one call. Use only values he gave or asked for. Passwords, payment details and files are his. When he said no, do not ask again.',
  parameters: {
    type: 'object',
    properties: {
      tab: { type: 'string', description: 'The name of the tab from web_tabs_list.' },
      reason: { type: 'string', description: 'One short sentence for the owner: what you have to do there.' },
      open: { type: 'string', description: 'The name of a link of the page, or an address of the same site.' },
      ...USE_PARAMETERS,
    },
    required: ['tab', 'reason'],
  },
};

const REASON_MOST = 300;
const APPS = new Set(['localhost', '127.0.0.1', '[::1]']);

const DENIED = 'Error: the owner said no to a release of this tab. Do not ask again unless he wants it, and say so in the answer.';
const NETWORK = "Error: this address lies in the owner's network. It can be read, but not used.";
const MOVED = 'Error: the tab went elsewhere while the owner was asked, so nothing was released. List the tabs again if the question still needs it.';
/** Why the work ended before the page could be handed over. */
const ENDED: Readonly<Record<string, string>> = {
  denied: 'the owner said no. Nothing of it was done. Do not try it again unless he asks',
  skipped: 'the owner uses the tab himself and went on without it',
  stopped: 'the owner stopped it, and his release is over',
  closed: 'the owner closed the tab',
  left: 'the page led to another site. Drey stopped that, and the release of the tab is over',
  went: 'the tab stands on another site now, so its release is over',
};

export interface OwnTabsUseDeps {
  readonly check: TabsCheck;
  readonly tabs: Pick<WebTabs, 'reader'>;
  readonly own: Pick<OwnTabs, 'idOf' | 'unnamed' | 'closed'>;
  readonly releases: Pick<TabReleases, 'find' | 'ask' | 'give' | 'close'>;
  readonly reads: Pick<ReadTabs, 'read' | 'isMixed'>;
  readonly now?: () => Date;
}

type Tell = (change: Partial<WebTabPage>) => void;
interface Place {
  readonly tab: OwnTab;
  readonly site: string;
}

export class OwnTabsUse {
  constructor(private readonly deps: OwnTabsUseDeps) {}

  async use(args: Record<string, unknown>, chat: WebTabChat | undefined, signal = new AbortController().signal): Promise<OwnTabsAnswer> {
    const asked = useOf(args);
    if (typeof asked === 'string') {
      return refused(asked);
    }
    const { reader } = this.deps.tabs;
    const id = this.deps.own.idOf(args['tab'], chat);
    if (chat === undefined || reader === null || id === undefined) {
      return refused(await this.deps.own.unnamed(args['tab'], chat));
    }
    const place = await this.placeOf(id, chat);
    if ('text' in place) {
      return place;
    }
    let page: WebTabPage = { ...EMPTY, site: new URL(place.tab.url).host, title: titleOf(place.tab), state: 'opened', via: 'use' };
    const tell: Tell = (change) => chat.page((page = { ...page, ...change }));
    const release = this.deps.releases.find({ chat: chat.chat, tab: id, site: place.site }) ?? (await this.askFor(place, { chat, reason: oneLine(String(args['reason'] ?? '')).slice(0, REASON_MOST), tell, signal }));
    if (typeof release === 'string') {
      return refused(release);
    }
    const open = typeof args['open'] === 'string' && args['open'] !== '' ? args['open'] : null;
    const does = asked.fill.length > 0 || asked.press !== null || open !== null;
    const read = await reader.useOwn(
      {
        tab: id,
        release,
        turn: turnOf(chat),
        mixed: this.deps.reads.isMixed(chat.chat, release.site),
        ...(does ? { use: { ...asked, open } } : {}),
        opened: ({ url, title }) => tell({ title: titleOf({ url, title }) }),
        waits: (need) => (need === null ? page.state === 'waiting' && tell({ state: 'opened' }) : tell({ state: 'waiting', need })),
      },
      signal,
    );
    return this.answer(read, release, { chat, tell });
  }

  /** The tab as it stands, if it is open to the Assistant now. */
  private async placeOf(id: string, chat: WebTabChat): Promise<Place | OwnTabsAnswer> {
    const tab = this.deps.tabs.reader?.ownTabs().find((one) => one.id === id);
    const ruling = tab === undefined ? null : await this.deps.check(tab.url);
    if (tab === undefined || ruling === null || 'refused' in ruling) {
      this.deps.releases.close(id, tab === undefined ? null : new URL(tab.url).origin);
      return this.deps.own.closed(ruling, chat);
    }
    return { tab, site: new URL(tab.url).origin };
  }

  /** The card, and after his yes the release; a string says why there is none. */
  private async askFor({ tab, site }: Place, { chat, reason, tell, signal }: { readonly chat: WebTabChat; readonly reason: string; readonly tell: Tell; readonly signal: AbortSignal }): Promise<TabRelease | string> {
    const url = new URL(site);
    const isHere = APPS.has(url.hostname);
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    const where = isHere ? { port } : isHisNumber(url) ? { network: true as const } : {};
    if (!isHere && !isHisNumber(url) && isOfNetwork(url)) {
      tell({ state: 'failed' });
      return NETWORK;
    }
    const answer = await this.deps.releases.ask({ title: titleOf(tab), reason, ...where }, (need) => tell(need === null ? { state: 'opened' } : { state: 'waiting', need }), signal);
    if (answer === 'skip') {
      tell({ state: 'denied' });
      return DENIED;
    }
    const app = isHere || answer === 'own-app';
    const now = await this.placeOf(tab.id, { ...chat, page: () => undefined });
    signal.throwIfAborted();
    if ('text' in now || now.site !== site) {
      tell({ state: 'text' in now ? 'failed' : 'left' });
      return 'text' in now ? now.text : MOVED;
    }
    tell({ released: { at: (this.deps.now?.() ?? new Date()).toISOString(), ...(app ? { app: true } : {}) } });
    return this.deps.releases.give({ chat: chat.chat, tab: tab.id, site, app, everyTab: isHere });
  }

  /** The site is asked for again here, and the text goes on only from where the release holds. */
  private async answer(read: WebTabRead, release: TabRelease, { chat, tell }: { readonly chat: WebTabChat; readonly tell: Tell }): Promise<OwnTabsAnswer> {
    const did = read.kind === 'no-tab' ? undefined : read.did;
    if (did !== undefined) {
      const { fault: _fault, ...done } = did;
      tell({ did: done });
    }
    if (read.kind !== 'page') {
      const isElsewhere = read.kind === 'failed' && (read.reason === 'left' || read.reason === 'went');
      tell({ state: isElsewhere ? 'left' : read.kind === 'no-tab' ? 'failed' : read.kind });
      const why = ENDED[read.kind === 'failed' ? read.reason : read.kind] ?? 'the tab could not be used. List the tabs again if the question still needs it';
      const done = did === undefined || (did.filled.length === 0 && did.pressed === undefined && did.opened === undefined) ? '' : `${didWords({ ...did, fault: undefined })} Then: `;
      return refused(done === '' ? `Error: ${why}. Say so in the answer.` : `${done}${why}. Say so in the answer.`);
    }
    const ruling = await this.deps.check(read.url);
    if ('refused' in ruling || new URL(read.url).origin !== release.site) {
      release.end();
      return this.deps.own.closed('refused' in ruling ? ruling : null, chat);
    }
    const { controls = [] } = read;
    this.deps.reads.read(chat.chat, read.url);
    const title = titleOf(read);
    const body = htmlToMarkdown(read.html);
    const lines = body.split('\n').filter((line) => line.trim() !== '').length;
    tell({ title, state: 'read', at: (this.deps.now?.() ?? new Date()).toISOString(), lines });
    const text = title === '' || body.startsWith('# ') ? body : `# ${title}\n\n${body}`;
    const parts = [did === undefined ? '' : didWords(did), `The owner's tab ${shownAddress(read.url).address}`, controlsWords(controls, WEB_TAB_USE_TOOL_NAME), capText(text === '' ? '(no text)' : text, undefined)];
    return { text: parts.filter((part) => part !== '').join('\n\n'), sent: true };
  }
}

/** A private number: what answers there cannot be changed by a name server. */
const isHisNumber = ({ hostname }: URL): boolean => /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\.[\d.]+$|^\[f[cd][\da-f]{2}:/.test(hostname);

/** Another computer at hand, or a name of this one that is no app's: a router, a storage. */
function isOfNetwork({ hostname }: URL): boolean {
  const host = hostname.replace(/^\[|\]$/g, '');
  return isPrivateAddress(host) || (!/^[\d.]+$|:/.test(host) && isLocalName(host));
}

function turnOf({ typed }: WebTabChat): string {
  const his = typed();
  return `${his.length} ${his.at(-1) ?? ''}`;
}
