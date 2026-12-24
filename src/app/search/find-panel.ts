// i18n: catalog
import type { DreyPluginApi, FindHeaderHandle, FindQuery, PanelMenuRow } from '../../../shared/plugin-api/renderer';
import { formatSearchResultsDoc } from '../../../shared/section-search';
import { el, iconButton } from './dom';
import { HitRows } from './hit-rows';
import { ReplaceRow } from './replace-row';
import type { SearchReplace } from './search-replace';
import type { SearchSession } from './search-session';
import { SearchSwitches } from './search-switches';

type WidgetContrib = Parameters<DreyPluginApi['ui']['registerWidget']>[0];

/** How close to the list's end a scroll loads the next page. */
const LOAD_AHEAD_PX = 240;

/**
 * The panel `find`: the field, where to look, the switches, Replace, and the hits under them, one group per note. Nothing
 * moves while a search runs: the list of before stands until the new one is complete, and what the list cannot know
 * stands at the bottom edge.
 */
export class FindPanel {
  private header: FindHeaderHandle | null = null;
  private focusWaits = false;
  private readonly rows: HitRows;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: SearchSession,
    private readonly replace: SearchReplace,
  ) {
    this.rows = new HitRows(api, session, (note) => void replace.run(note));
  }

  get widget(): WidgetContrib {
    return {
      id: 'find',
      title: this.api.i18n.t('search.title'),
      icon: 'search',
      aliases: ['search'],
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 260,
      order: 30,
      flush: true,
      tabView: true,
      status: () => this.status(),
      headerActions: (host) => this.moreButton(host),
      mount: (body) => this.mount(body),
    };
  }

  /** Focuses the field, at once or as soon as the dock has mounted the panel. */
  focus(): void {
    this.focusWaits = true;
    window.setTimeout(() => this.takeFocus(), 0);
  }

  private takeFocus(): void {
    if (this.focusWaits && this.header !== null) {
      this.focusWaits = false;
      this.header.focus();
    }
  }

  private status(): string | null {
    const { state, prefs } = this.session;
    if (!state.ran || state.error !== null || state.hits.length === 0) {
      return null;
    }
    return prefs.scope === 'file'
      ? this.api.i18n.t('search.status.hits_note', { hits: state.total })
      : this.api.i18n.t('search.status.hits', { hits: state.total, files: state.files });
  }

  private moreButton(host: HTMLElement): () => void {
    let close: (() => void) | null = null;
    const more = iconButton(this.api, 'more-horizontal', this.api.i18n.t('search.more'), () => {
      if (close !== null) {
        close();
        return;
      }
      close = this.api.ui.openPanelMenu(more, this.menu(), () => (close = null));
    });
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    host.appendChild(more);
    return () => {
      close?.();
      more.remove();
    };
  }

  private menu(): PanelMenuRow[] {
    const { session } = this;
    const { prefs, state } = session;
    const t = this.api.i18n.t;
    return [
      { kind: 'check', label: t('search.menu.include_chats'), checked: prefs.includeChats, run: () => this.toggle('includeChats') },
      { kind: 'separator' },
      {
        kind: 'item',
        label: t('search.menu.export'),
        disabled: !state.ran || state.hits.length === 0,
        ...(state.hits.length === 0 ? { title: t('search.menu.export_empty') } : {}),
        // Every hit with its text, read page by page: the list holds snippets only.
        run: () => {
          const query = session.currentQuery();
          void session.allHitsWithText().then((hits) => this.api.documents.openScratch('search-results.md', formatSearchResultsDoc(query, hits, session.vaultName)));
        },
      },
    ];
  }

  private toggle(key: 'matchCase' | 'wholeWord' | 'regex' | 'replaceOpen' | 'includeChats'): void {
    const { session } = this;
    session.prefs[key] = !session.prefs[key];
    session.persistPrefs();
    if (key !== 'replaceOpen') {
      this.searchAgain();
    }
    session.notify();
  }

  /** Another option or scope: the list answers it at once. */
  private searchAgain(): void {
    if (this.session.enough() || this.session.state.ran) {
      void this.session.run();
    }
  }

  private query(): FindQuery {
    const { state, prefs } = this.session;
    return { tags: state.queryTags, text: state.queryText, scope: prefs.scope };
  }

  private mount(body: HTMLElement): () => void {
    const { api, session, rows } = this;
    const { prefs, state } = session;
    const t = api.i18n.t;
    body.classList.add('find');
    const header = api.ui.createFindHeader({
      icon: 'search',
      label: t('search.field.aria'),
      query: this.query(),
      onChange: (query, cause) => {
        state.queryTags = [...query.tags];
        state.queryText = query.text;
        if (cause === 'scope') {
          prefs.scope = query.scope;
          session.persistPrefs();
          this.searchAgain();
        } else if (cause === 'clear') {
          session.clear();
        } else if (cause === 'submit') {
          void session.run();
        } else {
          session.typed();
        }
        session.notify();
      },
    });
    const switches = new SearchSwitches(api, (key) => this.toggle(key));
    header.actions.append(...switches.elements());
    const list = el('div', 'find-list');
    header.attachList(list);
    const replaceRow = new ReplaceRow(api, session, () => void this.replace.run(), () => rows.showReplacement(list));
    const foot = el('div', 'find-foot');
    body.append(header.element, replaceRow.element, list, foot);
    this.header = header;

    const drawn = { hits: '', answers: '', counted: '' };
    const render = (): void => {
      api.ui.refreshStatus();
      header.show(this.query(), { withNotes: session.withNotes(), failed: state.error !== null || state.unfinished !== null });
      switches.show(prefs, state.queryText.trim() !== '');
      replaceRow.show();
      this.drawFoot(foot);
      const hits = JSON.stringify([state.revision, state.ran, state.error, prefs.replaceOpen, this.hint()]);
      if (hits === drawn.hits) {
        return;
      }
      drawn.hits = hits;
      const top = state.answers === drawn.answers ? list.scrollTop : 0;
      drawn.answers = state.answers;
      redraw(list, this.content());
      list.scrollTop = top;
      const count = this.status() ?? (state.ran ? list.textContent : '');
      if (count !== drawn.counted) {
        drawn.counted = count;
        header.announce(count);
      }
    };
    list.addEventListener('scroll', () => {
      if (session.hasMore() && list.scrollTop + list.clientHeight >= list.scrollHeight - LOAD_AHEAD_PX) {
        void session.loadMore();
      }
    });
    const unsubscribe = session.subscribe(render);
    render();
    this.takeFocus();
    return () => {
      unsubscribe();
      header.dispose();
      this.header = null;
    };
  }

  /** The one line in the place of the hits, where there are none. */
  private hint(): string | null {
    const { session } = this;
    const { state, prefs } = session;
    const t = this.api.i18n.t;
    if (state.error !== null) {
      return null;
    }
    if (prefs.scope === 'file' && session.hasQuery() && session.activeTextDoc() === null) {
      return t('search.empty.no_note');
    }
    if (!state.ran) {
      return state.waitsForEnter && session.hasQuery() ? t('search.empty.not_run') : null;
    }
    // "No matches" would be a claim that an index with gaps cannot make.
    if (state.hits.length > 0 || state.indexing || state.unread.length > 0) {
      return null;
    }
    return t(state.ignoresSome ? 'search.empty.hits_ignored' : 'search.empty.hits');
  }

  private content(): Node[] {
    const { api, session } = this;
    const { state } = session;
    const t = api.i18n.t;
    if (session.noWorkspace()) {
      const action = { label: t('search.empty.new_workspace'), icon: 'plus', run: () => api.commands.run('workspace.new') };
      return [api.ui.state({ kind: 'empty', text: t('search.empty.no_workspace'), action })];
    }
    if (state.error !== null) {
      return [api.ui.state({ kind: 'failed', text: state.error })];
    }
    const hint = this.hint();
    if (hint !== null) {
      return [api.ui.state({ kind: 'empty', text: hint })];
    }
    const groups = this.rows.groups();
    if (!session.hasMore()) {
      return groups;
    }
    const more = el('div', 'find-more');
    const button = iconButton(api, 'arrow-down', t('search.load_more'), () => void session.loadMore());
    button.dataset['findRow'] = 'more';
    more.appendChild(button);
    return [...groups, more];
  }

  private drawFoot(foot: HTMLElement): void {
    const { state } = this.session;
    const t = this.api.i18n.t;
    const unread = state.unread.length === 0 ? null : t('search.unread', { places: state.unread.join(', ') });
    const lines = [state.unfinished, state.notice, state.indexing ? t('search.index_building') : null, unread].filter((line) => line !== null);
    const text = lines.join(' ');
    foot.hidden = text === '';
    if (foot.textContent !== text) {
      foot.replaceChildren(this.api.ui.icon('triangle-alert'), el('span', undefined, text));
    }
  }
}

/** Puts other rows into the list; the focus stays on the same row where it is still there. */
function redraw(list: HTMLElement, content: readonly Node[]): void {
  const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['findRow'] : undefined;
  list.replaceChildren(...content);
  if (focused !== undefined) {
    const all = [...list.querySelectorAll<HTMLElement>('[data-find-row]')];
    (all.find((row) => row.dataset['findRow'] === focused) ?? all[0])?.focus();
  }
}
