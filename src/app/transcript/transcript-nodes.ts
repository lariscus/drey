// i18n: catalog
/**
 * The nodes of the chat transcript's entries (req-390, ADR-0110): one
 * builder per generic entry kind, in the look of the tickets run view.
 * `transcript.ts` decides which entries are drawn again; this file only
 * draws them. Callbacks are looked up through `ctx.current` at click time,
 * so a kept node always calls the newest entry's function.
 */
import type { TranscriptAction, TranscriptEntry } from '../../../shared/plugin-api/renderer';
import { clockOf, el, elapsedClock, type TranscriptDeps } from './transcript-dom';
import { noteCard } from './transcript-note';
import { attachmentsNode, chevron, imagesNode, shownNode, toolRow } from './transcript-parts';
import { activityNode } from './transcript-activity-node';
import { givenNode } from './transcript-given';
import type { ActivityGroup } from './transcript-activity';

type Entry = TranscriptEntry;
type Of<K extends Entry['kind']> = Extract<Entry, { kind: K }>;

/** What the builders need of the transcript that owns them. */
export interface EntryNodeContext {
  readonly deps: TranscriptDeps;
  readonly markdown: (text: string) => HTMLElement;
  /** The entry of the last update with this key, nested ones too. */
  readonly current: (key: string) => Entry | undefined;
  /** Folds the reader opened or closed by hand, by key. */
  readonly userOpen: Map<string, boolean>;
}

/** The builders a transcript draws with. */
export interface EntryNodes {
  entryNode(entry: Entry): HTMLElement;
  /** Updates a drawn thinking fold in place (D-109). */
  fillThought(node: HTMLElement, entry: Of<'thinking'>): void;
  /** `running · 0:42` for a call that started at `since`. */
  runningLabel(since: number): string;
  /** req-848: the turn's line, live since `since` (ms) while it runs. */
  activity(group: ActivityGroup, since: number): HTMLElement;
}

/** The parts of a thinking fold that a growing thought updates in place. */
interface ThoughtParts {
  readonly preview: HTMLElement;
  readonly duration: HTMLElement;
  readonly body: HTMLElement;
}

/** The muted `· 4s` after a fold's label (req-423); empty when the entry carries none. */
function durationNode(duration: string | undefined): HTMLElement {
  const node = el('span', 'tx-duration');
  setDuration(node, duration);
  return node;
}

function setDuration(node: HTMLElement, duration: string | undefined): void {
  node.textContent = duration !== undefined && duration !== '' ? `· ${duration}` : '';
  node.hidden = node.textContent === '';
}

/** Words that are no Markdown, as they stand. */
function plainReply(text: string): HTMLElement {
  const root = el('div', 'tx-reply');
  root.append(el('p', undefined, text));
  return root;
}

export function createEntryNodes(ctx: EntryNodeContext): EntryNodes {
  const { deps, markdown, userOpen } = ctx;
  const thoughts = new WeakMap<HTMLElement, ThoughtParts>();
  const runningLabel = (since: number): string => deps.t('transcript.running', { time: elapsedClock(Date.now() - since) });

  const actionsOf = (key: string): readonly TranscriptAction[] => {
    const entry = ctx.current(key);
    return entry !== undefined && 'actions' in entry ? (entry.actions ?? []) : [];
  };

  const actionButton = (key: string, action: TranscriptAction, className: string): HTMLButtonElement => {
    const button = el('button', className);
    button.type = 'button';
    button.disabled = action.disabled === true;
    if (action.icon !== undefined) {
      button.title = action.label;
      button.setAttribute('aria-label', action.label);
      button.append(deps.icon(action.icon, 14));
    } else {
      button.textContent = action.label;
    }
    if (action.primary === true) {
      button.classList.add('primary');
    }
    button.addEventListener('click', () => {
      actionsOf(key)
        .find((a) => a.id === action.id)
        ?.run();
    });
    return button;
  };

  const actionRow = (key: string, actions: readonly TranscriptAction[] | undefined, className: string): HTMLElement | null => {
    if (actions === undefined || actions.length === 0) {
      return null;
    }
    const row = el('div', className);
    row.append(...actions.map((action) => actionButton(key, action, action.icon !== undefined ? 'tx-action' : 'tx-btn')));
    return row;
  };

  /**
   * D-206: a closed fold holds no body in the page. A copy across a closed `<details>` keeps the tags
   * of its hidden body and drops their text, which a paste reads as bare list markers and empty fences;
   * so the body is attached while the fold is open and taken out when it closes.
   */
  const fold = (key: string, openByDefault: boolean, summary: HTMLElement, body: HTMLElement, className: string): HTMLDetailsElement => {
    const details = el('details', className);
    const follow = (open: boolean): void => {
      if (open && body.parentNode !== details) {
        details.append(body);
      } else if (!open) {
        body.remove();
      }
    };
    details.open = userOpen.get(key) ?? openByDefault;
    summary.addEventListener('click', () => {
      userOpen.set(key, !details.open); // the fold (the default action) is about to flip it
      if (!details.open) {
        follow(true); // in before it opens, so the open fold never paints empty
      }
    });
    // `toggle` follows every change: the click's, and the host's or a spec's `open`.
    details.addEventListener('toggle', () => follow(details.open));
    details.append(summary);
    follow(details.open);
    return details;
  };

  /** D-153 (SDK 1.108): a row with an action is a control — the newest entry's action runs on click, Enter or Space. */
  const linkRow = (row: HTMLElement, key: string, action: TranscriptAction): void => {
    row.classList.add('tx-step-link');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.title = action.label;
    row.setAttribute('aria-label', action.label);
    const run = (): void => {
      const now = ctx.current(key);
      (now?.kind === 'tool' ? now.action : undefined)?.run();
    };
    row.addEventListener('click', run);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        run();
      }
    });
  };

  const toolNode = (entry: Of<'tool'>): HTMLElement => {
    const { note } = entry.tool;
    if (note !== undefined) {
      // req-417: the note opens in the read-only editor, built only while the step is open.
      const card = noteCard(deps, note);
      const details = fold(entry.key, false, toolRow(entry.tool, 'summary', deps, runningLabel), card.node, 'tx-step-fold');
      const follow = (): void => (details.open ? card.mount() : card.unmount());
      details.addEventListener('toggle', follow);
      follow();
      return details;
    }
    if (entry.tool.detail === undefined || entry.tool.detail === '') {
      const row = toolRow(entry.tool, 'div', deps, runningLabel);
      if (entry.action !== undefined) {
        linkRow(row, entry.key, entry.action);
      }
      return row;
    }
    const body = el('pre', 'tx-step-detail', entry.tool.detail);
    return fold(entry.key, false, toolRow(entry.tool, 'summary', deps, runningLabel), body, 'tx-step-fold');
  };

  const thinkingNode = (entry: Of<'thinking'>): HTMLElement => {
    const summary = el('summary', 'tx-think-head');
    const preview = el('span', 'tx-think-preview');
    const duration = durationNode(entry.duration);
    summary.append(el('span', 'tx-chevron', '›'), el('span', 'tx-think-label', deps.t('chat.thinking.label')), duration, preview, chevron(deps));
    const body = el('div', 'tx-think-body');
    const details = fold(entry.key, entry.open === true, summary, body, 'tx-think');
    thoughts.set(details, { preview, duration, body });
    fillThought(details, entry);
    return details;
  };

  function fillThought(node: HTMLElement, entry: Of<'thinking'>): void {
    const parts = thoughts.get(node);
    if (parts === undefined) {
      return;
    }
    parts.preview.textContent = entry.text.replace(/\s+/g, ' ').trim();
    setDuration(parts.duration, entry.duration);
    const tail = parts.body.scrollHeight - parts.body.scrollTop - parts.body.clientHeight < 24;
    parts.body.replaceChildren(markdown(entry.text));
    node.classList.toggle('tx-live', entry.live === true);
    if (entry.live === true && tail) {
      parts.body.scrollTop = parts.body.scrollHeight;
    }
  }

  const userNode = (entry: Of<'user'>): HTMLElement => {
    const node = el('div', 'tx-you');
    const hasWords = (entry.markdown ?? entry.text ?? '') !== '';
    if (hasWords) {
      const bubble = el('div', 'tx-you-bubble');
      if (entry.markdown !== undefined) {
        bubble.classList.add('tx-you-rich');
        bubble.append(markdown(entry.markdown));
      } else {
        bubble.textContent = entry.text ?? '';
      }
      node.append(bubble);
    }
    for (const part of [imagesNode(entry, ctx.current, () => deps.activeVaultId?.() ?? null), attachmentsNode(entry, ctx.current)]) {
      if (part !== null) {
        node.append(part);
      }
    }
    // req-809: the message's clock leads its quiet line, beside the buttons when it has some; it rests with the line.
    const clock = clockOf(deps, entry);
    const actions = actionRow(entry.key, entry.actions, 'tx-actions') ?? (clock === undefined ? null : el('div', 'tx-actions'));
    if (actions !== null) {
      if (clock !== undefined) {
        actions.prepend(el('span', 'tx-time', clock));
      }
      node.append(actions);
    }
    return node;
  };

  const replyNode = (entry: Of<'reply'>): HTMLElement => {
    const reply = entry.plain === true ? plainReply(entry.markdown) : markdown(entry.markdown);
    if (entry.live === true) {
      reply.classList.add('tx-live');
      (reply.lastElementChild ?? reply).classList.add('model-working-after');
    }
    // req-809: the clock leads the model line (req-423), the muted tail of the reply's button row.
    const tail = [clockOf(deps, entry), entry.meta].filter((part) => part !== undefined && part !== '').join(' · ');
    const own = tail !== '' ? entry.metaNode?.() : undefined;
    // The conversation host's Details button ends the row itself: clock and words stand in its card.
    const details = own?.classList.contains('tx-details') === true;
    const meta = tail !== '' && !details ? el('span', 'tx-meta', tail) : null;
    if (meta !== null && own !== undefined) {
      // req-848 (SDK 1.143): a host's own tail after the clock, in the same hover row.
      const clock = clockOf(deps, entry);
      meta.replaceChildren(...(clock !== undefined ? [document.createTextNode(`${clock} · `)] : []), own);
    }
    const actions = actionRow(entry.key, entry.actions, 'tx-actions tx-actions-start') ?? (meta !== null || details ? el('div', 'tx-actions tx-actions-start') : null);
    if (actions === null) {
      return reply;
    }
    // req-423: the model line is a muted tail of the button row, shown on hover in the chat look.
    const last = details ? own : meta;
    if (last !== undefined && last !== null) {
      actions.append(last);
    }
    const answer = el('div', 'tx-answer');
    answer.append(reply, actions);
    return answer;
  };

  const foldNode = (entry: Of<'fold'>): HTMLElement => {
    const summary = el('summary', 'tx-group-head');
    summary.append(el('span', 'tx-chevron', '›'), el('span', 'tx-group-count', entry.label), durationNode(entry.duration));
    if (entry.alert !== undefined && entry.alert !== '') {
      summary.append(el('span', 'tx-group-failed', entry.alert));
    }
    if (entry.hint !== undefined && entry.hint !== '') {
      summary.append(el('span', 'tx-group-last', entry.hint));
    }
    summary.append(chevron(deps));
    const body = el('div', 'tx-group-body');
    for (const child of entry.entries) {
      body.append(entryNode(child));
    }
    return fold(entry.key, entry.open === true, summary, body, 'tx-group');
  };

  const turnEndNode = (entry: Of<'turn-end'>): HTMLElement => {
    const node = el('div', 'tx-result');
    const rule = el('div', 'tx-result-rule');
    const chip = el('span', 'tx-result-chip', entry.label);
    if (entry.tone === 'paused') {
      chip.classList.add('tx-result-paused');
    }
    rule.append(chip);
    node.append(rule);
    if (entry.markdown !== undefined && entry.markdown !== '') {
      node.append(markdown(entry.markdown));
    }
    return node;
  };

  const noticeNode = (entry: Of<'notice'>): HTMLElement => {
    if (entry.tone === 'quiet') {
      return el('div', 'tx-setup', entry.text);
    }
    if (entry.tone === 'name') {
      return el('div', 'tx-name', entry.text);
    }
    const node = el('div', 'tx-system');
    node.dataset['tone'] = entry.tone ?? 'info';
    if (entry.tone === 'working') {
      node.append(el('span', 'tx-working-dot'));
    }
    if (entry.time !== undefined && entry.time !== '') {
      node.append(el('span', 'tx-time', entry.time));
    }
    node.append(el('span', 'tx-system-text', entry.text));
    if (entry.dismiss !== undefined) {
      node.classList.add('tx-dismissible');
      node.title = deps.t('transcript.dismiss');
      node.addEventListener('click', (event) => {
        if (!(event.target instanceof Element && event.target.closest('button') !== null)) {
          const now = ctx.current(entry.key);
          (now?.kind === 'notice' ? now.dismiss : undefined)?.();
        }
      });
    }
    const actions = actionRow(entry.key, entry.actions, 'tx-notice-actions');
    if (actions !== null) {
      node.append(actions);
    }
    return node;
  };

  const cardNode = (entry: Of<'card'>): HTMLElement => {
    const card = el('div', 'tx-card');
    card.dataset['state'] = entry.state;
    if (entry.title !== undefined && entry.title !== '') {
      card.append(el('div', 'tx-card-title', entry.title));
    }
    if (entry.markdown !== undefined && entry.markdown !== '') {
      const text = markdown(entry.markdown);
      text.classList.add('tx-card-text');
      card.append(text);
    }
    if (entry.body !== undefined) {
      card.append(entry.body());
    }
    if (entry.state === 'open') {
      const actions = actionRow(entry.key, entry.actions, 'tx-card-actions');
      if (actions !== null) {
        card.append(actions);
      }
    }
    if (entry.note !== undefined && entry.note !== '') {
      card.append(el('p', 'tx-card-note', entry.note));
    }
    return card;
  };

  function entryNode(entry: Entry): HTMLElement {
    switch (entry.kind) {
      case 'user':
        return userNode(entry);
      case 'reply':
        return replyNode(entry);
      case 'thinking':
        return thinkingNode(entry);
      case 'tool':
        return shownNode(toolNode(entry), entry.tool.pictures);
      case 'fold':
        return foldNode(entry);
      case 'given':
        return givenNode({ deps, markdown, fold }, entry);
      case 'turn-end':
        return turnEndNode(entry);
      case 'notice':
        return noticeNode(entry);
      case 'error': {
        const node = el('div', 'tx-error');
        node.append(el('span', 'tx-error-label', entry.label), el('span', 'tx-error-text', entry.text));
        return node;
      }
      case 'details': {
        const summary = el('summary', 'tx-diag-head');
        summary.append(el('span', 'tx-chevron', '›'), el('span', undefined, entry.label));
        return fold(entry.key, false, summary, el('div', 'tx-diag-body', entry.text), 'tx-diag');
      }
      case 'card':
        return cardNode(entry);
      case 'custom':
        return entry.render();
    }
  }

  const activity = (group: ActivityGroup, since: number): HTMLElement => activityNode({ deps, markdown, entryNode, fold }, group, since);

  return { entryNode, fillThought, runningLabel, activity };
}
