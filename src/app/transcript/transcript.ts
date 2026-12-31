// i18n: catalog
/**
 * The chat transcript (req-390, ADR-0110): one plain-DOM component for
 * every conversation surface, reached by plugins as `api.ui.createTranscript`.
 * It draws generic entries (`shared/plugin-api/transcript.ts`) in the look
 * of the tickets run view (req-58): tool calls as quiet rows, thinking as a
 * borderless fold with a one-line preview, a rule where a turn ends.
 *
 * `update` takes the whole list. An entry whose key and data are unchanged
 * keeps its node (a fold the reader opened stays open); a thinking entry
 * that grows is updated in place (D-109: its fold survives the stream).
 * Folds the reader toggles are recorded on the summary's click, before the
 * next repaint can rebuild them. The view follows new output while the
 * reader sits at the bottom. Scrolled away from it, a round *Jump to latest*
 * button floats above the bottom edge (req-531), with a dot once something
 * arrived below; a click glides to the end (instantly under reduced motion).
 *
 * `look: 'chat'` (req-392) puts `tx-chat` on the frame: the reading look
 * of `transcript-chat.css`. Every top-level node carries its kind
 * (`data-tx-entry`). The time column beside the chat (req-392's variant A+,
 * req-739) is gone (req-809): a message shows its clock in the line under
 * it, which rests until the pointer comes (`transcript-nodes.ts`).
 * The chat look also puts a day label (`.tx-day`) before the first entry of
 * each new local day (req-528, `transcript-days.ts`); a label is no entry.
 * req-848: the chat look draws each run of the turn's work as one line before its answer
 * (`transcript-activity.ts`), live while the turn runs; a `working` notice goes into it.
 */
import type { TranscriptEntry, TranscriptHandle, TranscriptOptions } from '../../../shared/plugin-api/renderer';
import { groupActivity, type ActivityGroup } from './transcript-activity';
import { clockText } from './transcript-activity-node';
import { arrange } from './transcript-arrange';
import { dayBreaks, dayLabel } from './transcript-days';
import { el, type TranscriptDeps } from './transcript-dom';
import { renderTranscriptMarkdown } from './transcript-markdown';
import { watchGrowth } from './transcript-growth';
import { createEntryNodes } from './transcript-nodes';

export type { TranscriptDeps } from './transcript-dom';

/** How close to the bottom still counts as "following" the output (px). */
const FOLLOW_SLACK = 40;

type Entry = TranscriptEntry;

/** What makes an entry look different: its data without the callbacks. */
export function entrySignature(entry: Entry): string {
  return JSON.stringify(entry, (_key, value: unknown) => (typeof value === 'function' ? undefined : value));
}

/** One drawn top-level entry. */
interface Drawn {
  readonly key: string;
  readonly sig: string;
  readonly kind: Entry['kind'];
  readonly node: HTMLElement;
}

export function createTranscript(deps: TranscriptDeps, options: TranscriptOptions = {}): TranscriptHandle {
  const frame = el('div', 'tx-frame');
  const chat = options.look === 'chat';
  frame.classList.toggle('tx-chat', chat);
  const scroller = el('div', 'tx');
  // Ctrl+A in the log selects the log's text, not the window (D-207): focusable by click, a select-all scope.
  scroller.tabIndex = -1;
  scroller.setAttribute('data-select-scope', '');
  const column = el('div', 'tx-column');
  scroller.append(column);
  const jump = el('button', 'tx-jump');
  jump.type = 'button';
  jump.title = deps.t('transcript.jump_latest');
  jump.setAttribute('aria-label', jump.title);
  jump.append(deps.icon('arrow-down', 16));
  jump.hidden = true;
  frame.append(scroller, jump);

  const markdownDeps = {
    highlight: deps.highlight,
    t: deps.t,
    icon: deps.icon,
    ...(options.inline !== undefined ? { inline: options.inline } : {}),
    ...(deps.diagram !== undefined ? { diagram: deps.diagram } : {}),
    ...(deps.placeMap !== undefined ? { placeMap: deps.placeMap } : {}),
  };
  const markdown = (text: string): HTMLElement => renderTranscriptMarkdown(markdownDeps, text);

  let following = true;
  let drawn: Drawn[] = [];
  /** Every entry of the last update by key, nested ones too: callbacks are looked up here, so a kept node calls the newest. */
  let current = new Map<string, Entry>();
  /** Folds the reader opened or closed by hand, by key — they win over the entry's default. */
  const userOpen = new Map<string, boolean>();
  /** The day label drawn before a top-level entry, by the entry's key (req-528). */
  let dayNodes = new Map<string, HTMLElement>();
  const { entryNode, fillThought, runningLabel, activity } = createEntryNodes({ deps, markdown, current: (key) => current.get(key), userOpen });
  let ticker: ReturnType<typeof setInterval> | null = null;
  /** req-848: when each live turn line first showed (ms), by key — its clock counts from there. */
  let liveSince = new Map<string, number>();

  const atBottom = (): boolean => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= FOLLOW_SLACK;
  /** Where the view stood last. Only a way up leaves the end: the log may grow before the browser tells of a scroll to it. */
  let stood = 0;
  const toBottom = (): void => {
    scroller.scrollTop = scroller.scrollHeight;
    stood = scroller.scrollTop;
  };
  /** Set while a click's glide runs, so the button does not come back half way down. */
  let seeking = false;
  /** The button and its pulse (`tx-jump-unread`): shown away from the end, the arrow pulsing once something arrived there. */
  const showJump = (show: boolean, arrived = false): void => {
    jump.hidden = !show;
    if (!show) {
      jump.classList.remove('tx-jump-unread');
    } else if (arrived) {
      jump.classList.add('tx-jump-unread');
    }
  };
  scroller.addEventListener('scroll', () => {
    const at = scroller.scrollTop;
    following = atBottom() || (following && !seeking && at >= stood);
    stood = at;
    if (following) {
      seeking = false;
    }
    showJump(!following && !seeking);
  });
  // The reader taking the wheel, a touch or a key ends a glide early.
  for (const type of ['wheel', 'touchstart', 'keydown'] as const) {
    scroller.addEventListener(type, () => (seeking = false), { passive: true });
  }
  const growth = watchGrowth(column, () => following && !seeking && toBottom());
  jump.addEventListener('click', () => {
    following = true;
    seeking = true;
    showJump(false);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    } else {
      seeking = false;
      toBottom();
    }
  });

  const TICKING = '[data-since], [data-clock-since]';
  const tick = (): void => {
    if (column.querySelector(TICKING) === null && ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }
    for (const pill of column.querySelectorAll<HTMLElement>('[data-since]')) {
      pill.textContent = runningLabel(Number(pill.dataset['since']));
    }
    for (const clock of column.querySelectorAll<HTMLElement>('[data-clock-since]')) {
      clock.textContent = clockText(Number(clock.dataset['clockSince']));
    }
  };
  /** D-206: a closed fold holds no rows, so a running call in it starts the clock when the fold opens. */
  const startTicker = (): void => {
    if (ticker === null && column.querySelector(TICKING) !== null) {
      tick();
      ticker = setInterval(tick, 1000);
    }
  };
  column.addEventListener('toggle', () => queueMicrotask(startTicker), true);

  const index = (entries: readonly Entry[]): Map<string, Entry> => {
    const map = new Map<string, Entry>();
    const walk = (list: readonly Entry[]): void => {
      for (const entry of list) {
        map.set(entry.key, entry);
        if (entry.kind === 'fold') {
          walk(entry.entries);
        }
      }
    };
    walk(entries);
    return map;
  };

  /** The kind a top-level node carries (`data-tx-entry`). */
  const mark = (node: HTMLElement, entry: Entry): void => {
    node.dataset['txEntry'] ??= entry.kind === 'card' ? `card-${entry.state}` : entry.kind;
  };

  /**
   * req-848: the entries as drawn — in the chat look each run of the turn's work is one line, a custom entry whose
   * version is the run's data and whether it is live; outside it the entries as they are.
   */
  const shown = (entries: readonly Entry[]): Entry[] => {
    if (!chat) {
      return [...entries];
    }
    const now = Date.now();
    const since = new Map<string, number>();
    const carried = [...liveSince.values()].pop();
    const out = groupActivity(entries).map((item): Entry => {
      if (item.kind !== 'activity') {
        return item;
      }
      const group: ActivityGroup = item;
      // A line that changes its key while it runs (the working notice alone, then her thought) keeps its clock.
      const start = group.live ? (group.working?.since ?? liveSince.get(group.key) ?? carried ?? now) : now;
      if (group.live) {
        since.set(group.key, start);
      }
      const line = { kind: 'custom', key: group.key, version: JSON.stringify(group), render: () => activity(group, start) } as const;
      return group.at !== undefined ? ({ ...line, at: group.at } as Entry) : line;
    });
    liveSince = since;
    return out;
  };

  /** One entry's node: the one of the last update at its place where nothing changed, updated in place, or drawn. */
  const draw = (entry: Entry, old: Drawn | undefined): { drawn: Drawn; changed: boolean } => {
    const sig = entrySignature(entry);
    if (old !== undefined && old.key === entry.key && old.sig === sig) {
      return { drawn: old, changed: false };
    }
    if (old !== undefined && old.key === entry.key && old.kind === 'thinking' && entry.kind === 'thinking') {
      fillThought(old.node, entry);
      return { drawn: { ...old, sig }, changed: true };
    }
    const node = entryNode(entry);
    mark(node, entry);
    return { drawn: { key: entry.key, sig, kind: entry.kind, node }, changed: true };
  };

  /** Puts each day label right before its entry, drops the ones no longer due. */
  const paintDays = (entries: readonly Entry[]): void => {
    const now = new Date();
    const breaks = chat ? dayBreaks(entries, now) : [];
    const next = new Map<string, HTMLElement>();
    drawn.forEach((item, i) => {
      const day = breaks[i] ?? null;
      if (day === null) {
        return;
      }
      const text = dayLabel(deps, day, now);
      const label = dayNodes.get(item.key) ?? el('div', 'tx-day');
      label.textContent = text;
      label.dataset['txDay'] = day;
      if (item.node.previousElementSibling !== label) {
        item.node.before(label);
      }
      next.set(item.key, label);
    });
    for (const [key, label] of dayNodes) {
      if (next.get(key) !== label) {
        label.remove();
      }
    }
    dayNodes = next;
  };

  /** req-785: a turn runs while an entry is live, a tool call runs or the working line stands -- what the entries already say. */
  const turnRuns = (): boolean =>
    [...current.values()].some((entry) => {
      switch (entry.kind) {
        case 'reply':
        case 'thinking':
          return entry.live === true;
        case 'tool':
          return entry.tool.state === 'running';
        case 'notice':
          return entry.tone === 'working';
        default:
          return false;
      }
    });

  const update = (given: readonly Entry[]): void => {
    const follow = following || atBottom();
    current = index(given);
    jump.toggleAttribute('data-working', turnRuns());
    const entries = shown(given);
    const next: Drawn[] = [];
    let changed = false;
    entries.forEach((entry, i) => {
      const one = draw(entry, drawn[i]);
      next.push(one.drawn);
      changed ||= one.changed;
    });
    changed ||= drawn.length > next.length;
    arrange(column, { before: drawn.map((item) => item.node), next: next.map((item) => item.node), labels: new Set(dayNodes.values()) });
    drawn = next;
    paintDays(entries);
    column.querySelector(':scope > .tx-empty')?.remove();
    if (entries.length === 0 && options.emptyText !== undefined) {
      column.append(el('div', 'tx-empty', options.emptyText));
    }
    startTicker();
    if (!changed) {
      return;
    }
    growth.drawn();
    if (follow) {
      following = true;
      toBottom();
    } else {
      showJump(true, true);
    }
  };

  return {
    element: frame,
    update,
    scrollToEnd: (): void => {
      following = true;
      seeking = false;
      showJump(false);
      toBottom();
    },
    dispose: (): void => {
      growth.stop();
      if (ticker !== null) {
        clearInterval(ticker);
        ticker = null;
      }
    },
  };
}
