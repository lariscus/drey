/** A line between two columns or two areas while it is moved. The sizes are drawn at once and belong to the layout when it is let go. */
export interface HeldSeam {
  /** How far the line is from where it was taken, to the right or down. */
  moveTo(by: number): void;
  release(): void;
}

/** What a line says of itself to a screen reader: the left or upper one's part of its two neighbours, in percent. */
export interface SeamValue {
  readonly now: number;
  readonly min: number;
  readonly max: number;
}

export function seamValueOf([before, after]: readonly [number, number], least: number): SeamValue {
  const pair = before + after;
  const percent = (px: number): number => (pair === 0 ? 50 : Math.round((px / pair) * 100));
  return { now: percent(before), min: percent(least), max: percent(pair - least) };
}

/** What the line itself needs to know (`Seam`). */
export interface SeamLine {
  value(): SeamValue;
  /** `null` where neither neighbour has anything to give. */
  hold(): HeldSeam | null;
  /** Both neighbours get the same size. */
  even(): void;
}
