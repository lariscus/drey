import { describe, expect, it } from 'vitest';
import { placesBetween, withoutPlace } from './index';
import { allReplaced, numbers, visible } from './places.spec-support';

type Pick = (below: number) => number;

const WORDS = 'Reise Bus See Zug Hütte Regen Wind Berg Suppe Stadt Karte Plan Woche Zimmer Balkon Museum Abend Morgen'.split(' ');
let count = 0;

function sentence(pick: Pick, length: number): string {
  return Array.from({ length }, () => (pick(6) === 0 ? `w${count++}` : WORDS[pick(WORDS.length)]!)).join(' ');
}

interface Grid {
  readonly heads: string[];
  readonly rows: string[][];
}

function grid(pick: Pick): Grid {
  const width = 2 + pick(3);
  const heads = Array.from({ length: width }, (_, i) => `Spalte ${i}`);
  const rows = Array.from({ length: 2 + pick(6) }, (_, r) => [`Zeile ${r}`, ...Array.from({ length: width - 1 }, () => (pick(5) === 0 ? '' : sentence(pick, 1 + pick(8))))]);
  return { heads, rows };
}

const written = ({ heads, rows }: Grid): string => [heads, heads.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

type Part = string | Grid;

function note(pick: Pick): Part[] {
  return Array.from({ length: 3 + pick(8) }, (): Part => {
    switch (pick(7)) {
      case 0:
        return `## ${sentence(pick, 2)}`;
      case 1:
        return Array.from({ length: 2 + pick(4) }, (_, i) => `${i % 3 === 2 ? '  ' : ''}- ${sentence(pick, 3 + pick(5))}`).join('\n');
      case 2:
        return Array.from({ length: 2 + pick(4) }, (_, i) => `${i + 1}. ${sentence(pick, 3 + pick(5))}`).join('\n');
      case 3:
        return grid(pick);
      case 4:
        return `\`\`\`\n${sentence(pick, 4)}\n\n${sentence(pick, 4)}\n\`\`\``;
      case 5:
        return `> ${sentence(pick, 6)}\n> ${sentence(pick, 3)}`;
      default:
        return sentence(pick, 4 + pick(20));
    }
  });
}

const textOf = (parts: readonly Part[]): string => `${parts.map((part) => (typeof part === 'string' ? part : written(part))).join('\n\n')}\n`;

function reworded(pick: Pick, text: string): string {
  const words = text.split(' ');
  for (let i = 0; i <= pick(3); i++) {
    words.splice(1 + pick(words.length), pick(3), sentence(pick, 1 + pick(2)));
  }
  return words.join(' ');
}

function changedGrid(pick: Pick, { heads, rows }: Grid): Grid {
  const next = { heads: [...heads], rows: rows.map((row) => [...row]) };
  const at = pick(next.rows.length);
  switch (pick(6)) {
    case 0:
      next.rows.splice(at, 1);
      break;
    case 1:
      next.rows.splice(at, 0, [`Neu ${count++}`, ...heads.slice(1).map(() => sentence(pick, 3))]);
      break;
    case 2: {
      const column = pick(heads.length + 1);
      next.heads.splice(column, 0, `Neue Spalte ${count++}`);
      next.rows.forEach((row) => row.splice(column, 0, sentence(pick, 2)));
      break;
    }
    case 3: {
      const column = 1 + pick(heads.length - 1);
      next.heads.splice(column, 1);
      next.rows.forEach((row) => row.splice(column, 1));
      break;
    }
    case 4:
      next.heads[pick(heads.length)] = `Umbenannt ${count++}`;
      break;
    default:
      next.rows[at]![1 + pick(heads.length - 1)] = sentence(pick, 4);
  }
  return next;
}

function rewritten(pick: Pick, parts: readonly Part[]): Part[] {
  const next = [...parts];
  for (let i = 0; i <= pick(5); i++) {
    const at = pick(next.length);
    const part = next[at]!;
    const what = pick(6);
    if (typeof part !== 'string') {
      next[at] = changedGrid(pick, part);
    } else if (what === 0 && next.length > 1) {
      next.splice(at, 1);
    } else if (what === 1) {
      next.splice(at, 0, sentence(pick, 6));
    } else if (what === 2 && /^(\d+\.|-) /.test(part)) {
      const lines = part.split('\n');
      lines.splice(1 + pick(lines.length), 0, `${part.startsWith('-') ? '-' : '7.'} ${sentence(pick, 4)}`);
      next[at] = lines.map((line, n) => line.replace(/^\d+/, `${n + 1}`)).join('\n');
    } else {
      next[at] = reworded(pick, part);
    }
  }
  return next;
}

/** Notes and what became of them, the same ones on every run. */
function cases(howMany: number): { before: string; now: string; seed: number }[] {
  return Array.from({ length: howMany }, (_, seed) => {
    const pick = numbers(seed + 1);
    const parts = note(pick);
    return { before: textOf(parts), now: textOf(rewritten(pick, parts)), seed };
  });
}

const CASES = cases(600);

describe('the places between two texts', () => {
  it('replaced by their text before, last to first, give the text before (no column among them)', () => {
    let tried = 0;
    for (const { before, now, seed } of CASES) {
      const places = placesBetween(before, now);
      if (places.every((place) => place.kind !== 'column')) {
        tried++;
        expect(allReplaced(now, places), `case ${seed}`).toBe(before);
      }
    }
    expect(tried).toBeGreaterThan(300);
  });

  it('taken back one after the other in any order, the quiet ones last, give the text before', () => {
    for (const { before, now, seed } of CASES) {
      const pick = numbers(seed + 77);
      let text = now;
      for (let left = visible(before, text); left.length > 0; left = visible(before, text)) {
        const next = withoutPlace(before, text, left[pick(left.length)]!.id)!;
        expect(visible(before, next).length, `case ${seed}: ${JSON.stringify(text)}`).toBeLessThan(left.length);
        text = next;
      }
      expect(allReplaced(text, placesBetween(before, text)), `case ${seed}`).toBe(before);
    }
  });

  it('taken back alone are gone, and every other one is still there', () => {
    for (const { before, now, seed } of CASES) {
      const places = visible(before, now);
      for (const place of places) {
        const left = visible(before, withoutPlace(before, now, place.id)!);
        expect(left.map(({ id }) => id).sort(), `case ${seed}, ${place.change} ${place.kind} ${JSON.stringify([before, now, place.old])}`).toEqual(
          places.filter(({ id }) => id !== place.id).map(({ id }) => id).sort(),
        );
      }
    }
  });
});
