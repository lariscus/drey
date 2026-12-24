/**
 * The usage ring (req-719, D40): the maths of one account's ring, without a
 * DOM. The ring shows the account's tightest window: quiet up to 80 % used,
 * a warning tone above, red when full, with the time the window frees. An
 * account whose provider reports no limits has no percent — the ring stays
 * empty (a dashed track) and Drey's own count stands beside it. The status
 * bar (host) and the tickets plugin (Settings, the details) both draw from
 * this file, so the two rings cannot disagree.
 */

/** The part of a quota window the ring reads (a `QuotaWindow` of the engine fits). */
export interface RingWindow {
  readonly name: string;
  /** The share left, 0–1; null when unknown. */
  readonly remaining: number | null;
  /** When the window resets (ISO); null when unknown. */
  readonly resetsAt: string | null;
  /** A count the runner keeps itself, against a limit it was given. */
  readonly used?: number;
  readonly limit?: number;
  /** The provider refused further use in this window. */
  readonly rejected?: boolean;
}

export type RingTone = 'quiet' | 'warn' | 'bad';

/** Quiet up to this share used; a warning above it. */
export const RING_WARN_FROM = 80;

/** What a ring shows: the tightest window's used share (null = empty ring), its tone and when it frees. */
export interface RingReading {
  /** 0 to 100, whole; null = no window can tell. */
  readonly percent: number | null;
  readonly tone: RingTone;
  /** The tightest window's name; null when there is none. */
  readonly window: string | null;
  /** ISO time the tightest window frees; null when it gives none. */
  readonly releaseAt: string | null;
}

export const EMPTY_RING: RingReading = { percent: null, tone: 'quiet', window: null, releaseAt: null };

/** A window's used share, 0 to 100 whole; null when it cannot tell (a count without a limit, an unread window). */
export function usedPercentOf(window: RingWindow): number | null {
  if (window.rejected === true) {
    return 100;
  }
  if (window.limit !== undefined && window.limit > 0 && window.used !== undefined) {
    return Math.min(100, Math.max(0, Math.round((window.used / window.limit) * 100)));
  }
  if (window.remaining !== null) {
    return Math.min(100, Math.max(0, Math.round((1 - window.remaining) * 100)));
  }
  return null;
}

/** Quiet up to 80 % used, a warning above, red when full (or refused). */
export function toneOfPercent(percent: number | null, rejected = false): RingTone {
  if (rejected || (percent !== null && percent >= 100)) {
    return 'bad';
  }
  return percent !== null && percent > RING_WARN_FROM ? 'warn' : 'quiet';
}

/** The ring of a set of windows: the one with the highest used share; ties go to the one that frees later. */
export function ringOf(windows: readonly RingWindow[]): RingReading {
  let best: { window: RingWindow; percent: number } | null = null;
  for (const window of windows) {
    const percent = usedPercentOf(window);
    if (percent === null) {
      continue;
    }
    const later = best !== null && percent === best.percent && Date.parse(window.resetsAt ?? '') > Date.parse(best.window.resetsAt ?? '');
    if (best === null || percent > best.percent || later) {
      best = { window, percent };
    }
  }
  if (best === null) {
    return EMPTY_RING;
  }
  return {
    percent: best.percent,
    tone: toneOfPercent(best.percent, best.window.rejected === true),
    window: best.window.name,
    releaseAt: best.window.resetsAt,
  };
}

/** Whole minutes from `now` to an ISO time, never negative; null for no time or one that does not parse. */
export function minutesUntil(iso: string | null, now: Date): number | null {
  if (iso === null) {
    return null;
  }
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now.getTime()) / 60_000));
}

/** The ring's drawing, in the board's numbers: a track, and an arc as long as the used share. */
export interface RingShape {
  readonly size: number;
  readonly radius: number;
  readonly stroke: number;
  readonly circumference: number;
  /** `stroke-dasharray` of the arc: the drawn part, then the rest; '' = no arc (an empty ring). */
  readonly arc: string;
  /** The track is dashed — an empty ring says "nothing is measured". */
  readonly dashed: boolean;
}

export function ringShapeOf(size: number, percent: number | null): RingShape {
  const stroke = size >= 20 ? 3.5 : 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return {
    size,
    radius,
    stroke,
    circumference,
    arc: percent === null ? '' : `${(circumference * Math.min(percent, 100)) / 100} ${circumference}`,
    dashed: percent === null,
  };
}
