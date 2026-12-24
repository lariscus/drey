/** The text is read whole, and as often in a part of this share: the same amount of text both times. */
const PARTS = 16;
/** How much longer the whole may take. A linear reader takes about as long, a quadratic one 16 times, one in between 4 times. */
const ALLOWED = 3;
/** Below this a pause of the machine weighs more than the work. A spec names a length at which a reader that grows too fast takes longer. */
const SHORT_MS = 50;
const ROUNDS = 10;

function msOf(run: (text: string) => unknown, text: string, times: number): number {
  const start = performance.now();
  for (let i = 0; i < times; i++) {
    run(text);
  }
  return performance.now() - start;
}

/**
 * Whether the time `run` needs grows with the length of its text and no faster, read from a text of `size` and from
 * one of a sixteenth of it, sixteen times. A limit in seconds would say how fast the machine is; here both sides take
 * equally long on it. The best of a few rounds counts, because a busy machine only ever adds time.
 */
export function growsWithLength(run: (text: string) => unknown, textOf: (size: number) => string, size: number): { readonly linear: boolean; readonly partsMs: number; readonly wholeMs: number } {
  const [part, whole] = [textOf(Math.round(size / PARTS)), textOf(size)];
  let [partsMs, wholeMs] = [Infinity, Infinity];
  let linear = false;
  for (let round = 0; round < ROUNDS && !linear; round++) {
    partsMs = Math.min(partsMs, msOf(run, part, PARTS));
    wholeMs = Math.min(wholeMs, msOf(run, whole, 1));
    linear = wholeMs < SHORT_MS || wholeMs < ALLOWED * partsMs;
  }
  return { linear, partsMs, wholeMs };
}
