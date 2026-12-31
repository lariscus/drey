import type { HighlightedSpan, TranscriptEntry } from '../../../shared/plugin-api/renderer';
import type { I18n } from '../../../shared/i18n';
import type { PlaceMapHost } from '@markdown-surface/place-map/place-map';
import type { DiagramRender } from './transcript-diagram';

/** What the transcript needs of the host. */
export interface TranscriptDeps {
  readonly highlight: (code: string, lang: string) => Promise<readonly HighlightedSpan[] | null>;
  readonly t: I18n['t'];
  /** A day label's date: `Tue, Nov 17` (req-528). */
  readonly formatDayDate: I18n['formatDayDate'];
  /** A message's time of day: `09:12`. */
  readonly formatTime: I18n['formatTime'];
  readonly icon: (name: string, size?: number) => SVGElement;
  /** The vault an image path without its own `vaultId` is read from. */
  readonly activeVaultId?: () => string | null;
  /** req-582: draws a ```mermaid fence of an answer — the editor's renderer; absent: the fence stays code. */
  readonly diagram?: (source: string, near: HTMLElement) => Promise<DiagramRender>;
  /** ADR-0229: what the ```map fence of an answer asks of the app; absent: the fence stays code. */
  readonly placeMap?: (source: string) => PlaceMapHost;
}

/** `document.createElement` with a class and text in one call. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** `0:42` — an elapsed span as the running pill shows it. */
export function elapsedClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** `+4 −1` — the lines an edit adds and removes. */
export function changesLabel(changes: { readonly added: number; readonly removed: number }): string {
  return `+${changes.added} −${changes.removed}`;
}

/** An ISO 8601 stamp with a time of day: `2026-11-18T09:12:04`, `2026-11-18T09:12:04.123Z`. A bare day has none. */
const STAMP_WITH_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * The clock a message shows in the line under it (req-809): its `time`, or the local time of day of its `at`
 * stamp when a host gave only that (`2026-11-18T09:12:04` gives `09:12`). A bare day (`2026-11-18`), a stamp
 * in another form and an entry with neither show none.
 */
export function clockOf(deps: Pick<TranscriptDeps, 'formatTime'>, entry: TranscriptEntry): string | undefined {
  const time = 'time' in entry ? entry.time : entry.kind === 'tool' ? entry.tool.time : undefined;
  if (time !== undefined && time !== '') {
    return time;
  }
  const at = 'at' in entry ? entry.at : entry.kind === 'tool' ? entry.tool.at : undefined;
  if (at === undefined || !STAMP_WITH_CLOCK.test(at)) {
    return undefined;
  }
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? undefined : deps.formatTime(date);
}
