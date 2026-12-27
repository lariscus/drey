/**
 * The graphics card the voice for both languages runs on: the one with the most memory of its own. It is measured once,
 * with a sentence, and measured again when it is another one. Its number can change with each start, so its name counts.
 */
import type { BothFault } from '../../shared/voice-setup';
import type { MeasuredCard } from '../choice-store';
import type { VoiceDevice } from './devices';

/** The model takes 3 GB. With less than this free, a language model on the same card would lose its place. */
const LEAST_FREE = 3_500_000_000;
/** The fastest speed of the page, 1.45, needs less than 0.69. */
const SLOWEST = 0.6;

export type FoundCard = { readonly kind: 'card'; readonly name: string; readonly measured: boolean } | { readonly kind: 'full' } | { readonly kind: 'fault'; readonly fault: BothFault };

export const slowFault = (card: MeasuredCard | null): BothFault | null => (card !== null && card.factor > SLOWEST ? { kind: 'slow', card: card.name, factor: card.factor } : null);

/** `crowded`: it is taken however little of it is free, because nothing else can read. */
export function cardAmong(devices: readonly VoiceDevice[] | null, kept: MeasuredCard | null, crowded: boolean): FoundCard {
  if (devices === null) {
    return { kind: 'fault', fault: { kind: 'blocked' } };
  }
  const own = devices.filter(({ type }) => type === 'gpu').sort((a, b) => b.total - a.total);
  const same = own.find(({ description }) => description === kept?.name);
  const card = same ?? own[0];
  if (card === undefined) {
    return { kind: 'fault', fault: { kind: 'no_card' } };
  }
  if (card.free < LEAST_FREE && !crowded) {
    return { kind: 'full' };
  }
  return { kind: 'card', name: card.description, measured: same !== undefined };
}
