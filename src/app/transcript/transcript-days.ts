// i18n: catalog
/**
 * The chat's day labels (req-528, board `chat-timeline-day.html`): which top-level entry
 * starts a new local calendar day, and what the label above it says. An entry's day comes
 * from its `at` (a tool row's from `tool.at`); an entry without one gets no label and does
 * not break a day. The first dated entry gets a label only when its day is not today, so a
 * chat of today shows none.
 */
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import type { TranscriptDeps } from './transcript-dom';

/** The local calendar day of a timestamp as `2026-11-24`, or null when it does not parse. */
export function localDayOf(at: string | undefined): string | null {
  if (at === undefined || at === '') {
    return null;
  }
  // A bare date would parse as UTC midnight; read it as the local day it names.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(at) ? `${at}T00:00` : at);
  return Number.isNaN(date.getTime()) ? null : dayKey(date);
}

function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function entryAt(entry: TranscriptEntry): string | undefined {
  if (entry.kind === 'tool') {
    return entry.tool.at;
  }
  return 'at' in entry ? entry.at : undefined;
}

/** Per top-level entry, the local day its label names, or null for no label. */
export function dayBreaks(entries: readonly TranscriptEntry[], now: Date): (string | null)[] {
  const today = dayKey(now);
  let previous: string | null = null;
  return entries.map((entry) => {
    const day = localDayOf(entryAt(entry));
    if (day === null) {
      return null;
    }
    const label = previous === null ? (day !== today ? day : null) : day !== previous ? day : null;
    previous = day;
    return label;
  });
}

/** `Today`, `Yesterday`, else weekday and date through `Intl`. */
export function dayLabel(deps: Pick<TranscriptDeps, 't' | 'formatDayDate'>, day: string, now: Date): string {
  if (day === dayKey(now)) {
    return deps.t('transcript.day.today');
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day === dayKey(yesterday)) {
    return deps.t('transcript.day.yesterday');
  }
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return deps.formatDayDate(new Date(year, month - 1, date), now);
}
