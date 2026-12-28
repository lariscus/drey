import { AWAY_IPC } from '../shared/away.js';
import type { AwayChats } from './away-chats';

/** What a window asks of the turns that came from a page outside Drey. */
export function handleAway(handle: (channel: string, run: (payload: unknown) => unknown) => void, away: Pick<AwayChats, 'runs' | 'stop'>): void {
  handle(AWAY_IPC.runs, () => away.runs());
  handle(AWAY_IPC.stop, (chat) => (typeof chat === 'string' && chat !== '' ? away.stop(chat) : false));
}
