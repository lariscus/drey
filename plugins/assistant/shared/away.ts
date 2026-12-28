/** What main and the window say to each other of the turns that came from a page outside Drey (`main/away-chats.ts`, `renderer/away-runs.ts`). */

export const AWAY_IPC = { runs: 'away:runs', stop: 'away:stop' } as const;

/** Pushed with every {@link AwayRun} there is, each time one begins or ends. */
export const AWAY_RUNS = 'away:running';

/** A turn of such a page runs, or waits, in the chat. */
export interface AwayRun {
  readonly chat: string;
  /** Milliseconds since the epoch. */
  readonly since: number;
}
