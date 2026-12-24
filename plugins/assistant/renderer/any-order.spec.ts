import { describe, expect, it } from 'vitest';
import { RELAY } from './any-order-relay';
import { anyOrderWorld } from './any-order-world';
import { MODEL_CHAT } from './chat-target';

/**
 * D-293, over the base's real parts and the Assistant's real engine: whatever the owner clicks, types, attaches and sends while chats open slowly or never,
 * turns fail after reading *Private* and the other chat's store is away, a message reaches the chat it was typed in or goes back
 * into that chat's draft, and no word typed in a chat that has read *Private* is written to disk.
 */

/** A repeatable series of numbers below `n`. */
function numbers(seed: number): (n: number) => number {
  let state = seed * 7919 + 1;
  return (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
}

const SEEDS = 60;
const STEPS = 90;

async function wander(seed: number): Promise<number> {
  const pick = numbers(seed);
  const w = await anyOrderWorld(pick);
  const { targets, waiting } = w;
  const end = (kinds: readonly string[], ok: () => boolean) => (): void => {
    const open = waiting.filter((one) => kinds.includes(one.kind));
    const one = open[pick(open.length || 1)];
    if (one !== undefined) {
      waiting.splice(waiting.indexOf(one), 1);
      if (ok()) {
        one.go();
      } else {
        one.fail();
      }
    }
  };
  const steps: (() => void)[] = [
    w.type,
    w.type,
    w.type,
    w.send,
    w.send,
    w.attach,
    () => {
      const chat = w.named();
      w.go(() => targets.openThread(chat), chat);
    },
    () => w.go(() => targets.newThread(), null),
    () => targets.select(pick(2) === 0 ? RELAY : MODEL_CHAT),
    end(['read'], () => pick(5) !== 0),
    end(['read'], () => true),
    end(['admit'], () => true),
    end(['turn'], () => pick(2) === 0),
    // A chat that never opens.
    () => void (pick(3) === 0 && waiting.some((one) => one.mayHang) && waiting.splice(waiting.findIndex((one) => one.mayHang), 1)),
    () => void (w.relay.state.away = pick(3) === 0),
  ];
  // The first chat of each is read before the store may go away: which one is newest must be known.
  const early = steps.slice(0, -2);
  let written = 0;
  for (let step = 1; step <= STEPS; step++) {
    const now = step < 15 ? early : steps;
    now[pick(now.length)]!();
    await w.settled();
    const at = `seed ${seed}, step ${step}`;
    expect([at, w.strays()]).toEqual([at, []]);
    expect([at, w.stored().match(/<\d+s>/gu)]).toEqual([at, null]);
    written += w.stored().length;
  }
  // Everything that still can ends; he leaves the chats that never open. Then every word is somewhere, once.
  w.relay.state.away = false;
  for (let round = 0; round < 30; round++) {
    waiting.splice(0).forEach((one) => one.go());
    await w.settled();
    if (round === 10 || round === 20) {
      for (const id of [RELAY, MODEL_CHAT]) {
        targets.select(id);
        w.go(() => targets.newThread(), null);
        await w.settled();
      }
    }
  }
  expect([seed, w.strays(), w.stored().match(/<\d+s>/gu)]).toEqual([seed, [], null]);
  expect([seed, w.kept()]).toEqual([seed, Array.from({ length: w.words() }, (_, i) => i + 1)]);
  return written;
}

describe('any order of clicks, words, files and sends, with slow and failing turns (D-293)', () => {
  it('every message reaches the chat it was typed in, every word waits in its own chat, and nothing private is written', async () => {
    let written = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      written += await wander(seed);
    }
    expect(written).toBeGreaterThan(0); // it does write the others
  }, 60_000);
});
