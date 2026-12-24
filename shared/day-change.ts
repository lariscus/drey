/**
 * Tells when the local calendar day changes, for what is drawn relative to "today". The timer runs to the next
 * midnight but never longer than a minute: a timer is late by the time the computer slept, and the clock may be
 * set. Coming back to the window looks at once.
 */
const LONGEST_WAIT_MS = 60_000;

/** The window, where there is one: this module is read by the main process's program too. */
interface FocusTarget {
  addEventListener?(type: 'focus', listener: () => void): void;
  removeEventListener?(type: 'focus', listener: () => void): void;
}

const day = (): string => new Date().toDateString();

function untilNextDay(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/** Calls `listener` each time the day is another one than before. The returned function ends it. */
export function onDayChange(listener: () => void): () => void {
  let seen = day();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = (): void => {
    clearTimeout(timer);
    timer = setTimeout(look, Math.min(untilNextDay(), LONGEST_WAIT_MS));
    if (day() !== seen) {
      seen = day();
      listener();
    }
  };
  look();
  const page = globalThis as FocusTarget;
  page.addEventListener?.('focus', look);
  return () => {
    clearTimeout(timer);
    page.removeEventListener?.('focus', look);
  };
}
