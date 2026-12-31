// i18n: catalog
import type { DreyPluginApi, SectionHit } from '../../../shared/plugin-api/renderer';
import type { NoteRef } from '../../../shared/note-changes/file-changes';
import { unquotedWords, Words } from '../../../shared/section-search';
import { el, iconButton } from './dom';
import { groupHits, markedParts, shownSnippet, splitPath, type HitGroup, type MarkedPart } from './hit-list';
import type { SearchSession } from './search-session';

/** Draws the hits: one group per note, folded or open, and a row of a heading and two lines of text for each hit. */
export class HitRows {
  /** The hit opened last; it stays marked. */
  private opened: string | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: SearchSession,
    private readonly replaceIn: (note: NoteRef) => void,
  ) {}

  groups(): HTMLElement[] {
    const names = this.nameWords();
    return groupHits(this.session.state.hits).map((group) => this.group(group, names));
  }

  /** What stands in the place of a match while Replace is open, without drawing the hits anew. */
  showReplacement(list: HTMLElement): void {
    for (const node of list.querySelectorAll('.find-ins')) {
      node.textContent = this.session.state.replacement;
    }
  }

  /** The words of the query, to mark them in the notes' names; a pattern marks nothing there. */
  private nameWords(): Words | null {
    const { text, match } = this.session.currentQuery();
    return match?.regex === true || !this.session.listIsCurrent()
      ? null
      : new Words(text, { caseSensitive: match?.caseSensitive === true, wholeWord: match?.wholeWord === true, forms: match?.forms === true ? unquotedWords(text) : [] });
  }

  private group(group: HitGroup, names: Words | null): HTMLElement {
    const { session } = this;
    const { name, folder } = splitPath(group.path);
    const open = !session.collapsedFiles.has(group.key);
    const wrap = el('div', 'find-group');
    const head = el('button', 'find-group-head');
    head.type = 'button';
    head.title = group.path;
    head.dataset['findRow'] = group.key;
    head.setAttribute('aria-expanded', String(open));
    const chevron = el('span', 'find-chevron');
    chevron.appendChild(this.api.ui.icon('chevron-down'));
    const title = el('span', 'find-group-name');
    title.append(...this.runs(markedParts(name, names?.placesIn(name).map(({ from, to }) => ({ from, to, kind: 'name' as const })))));
    head.append(chevron, title);
    if (folder !== '') {
      head.appendChild(el('span', 'find-group-folder', folder));
    }
    if (group.vaultId !== null && group.vaultId !== session.activeVaultId()) {
      head.appendChild(el('span', 'find-group-vault', session.vaultName(group.vaultId)));
    }
    head.appendChild(el('span', 'find-group-count', String(group.hits.length)));
    const rows = el('div', 'find-group-rows');
    rows.hidden = !open;
    rows.append(...group.hits.map((hit) => this.hit(hit)));
    head.addEventListener('click', () => this.fold(group.key, head, rows));
    const line = el('div', 'find-group-line');
    line.dataset['findLine'] = '';
    line.appendChild(head);
    if (session.prefs.replaceOpen && group.vaultId !== null) {
      const { path, vaultId } = group;
      const one = iconButton(this.api, 'replace', this.api.i18n.t('search.hit.replace_file', { path }), () => this.replaceIn({ vaultId, path }));
      one.dataset['findPart'] = '';
      line.appendChild(one);
    }
    wrap.append(line, rows);
    return wrap;
  }

  private fold(key: string, head: HTMLElement, rows: HTMLElement): void {
    const open = rows.hidden;
    rows.hidden = !open;
    head.setAttribute('aria-expanded', String(open));
    if (open) {
      this.session.collapsedFiles.delete(key);
    } else {
      this.session.collapsedFiles.add(key);
    }
  }

  private hit(hit: SectionHit): HTMLElement {
    const line = hit.matchLine ?? hit.line;
    const key = `${hit.vaultId ?? ''} ${hit.path}:${hit.line}`;
    const row = el('button', 'find-hit');
    row.type = 'button';
    row.dataset['findRow'] = key;
    if (this.opened === key) {
      row.setAttribute('aria-current', 'true');
    }
    const heading = el('span', 'find-hit-heading');
    heading.append(...this.runs(markedParts(hit.heading, hit.headingMarks)));
    const top = el('span', 'find-hit-head');
    top.append(heading, el('span', 'find-hit-loc', `:${line}`));
    if (hit.unsaved === true) {
      top.appendChild(el('span', 'find-hit-unsaved', this.api.i18n.t('search.hit.unsaved')));
    }
    const snippet = el('span', 'find-hit-snippet');
    snippet.append(...this.runs(shownSnippet(hit)));
    row.append(top, snippet);
    row.addEventListener('click', () => {
      row.closest('.find-list')?.querySelector('[aria-current]')?.removeAttribute('aria-current');
      row.setAttribute('aria-current', 'true');
      this.opened = key;
      void this.api.documents.open(hit.path, line, { vaultId: hit.vaultId });
    });
    return row;
  }

  /** The text with its matches marked; with Replace open, what goes and what comes for those it changes. */
  private runs(parts: readonly MarkedPart[]): Node[] {
    const { prefs, state } = this.session;
    return parts.flatMap(({ text, mark }): Node[] => {
      if (mark === undefined) {
        return [document.createTextNode(text)];
      }
      return prefs.replaceOpen && mark.kind === undefined ? [el('del', 'find-del', text), el('ins', 'find-ins', state.replacement)] : [el('mark', 'find-mark', text)];
    });
  }
}
