import { describe, expect, it } from 'vitest';
import { writeChange } from './change-store';
import { MrsfSidecar } from './mrsf-sidecar';

/** The same text proposed twice for one place: one of the two waits, wherever between the blank lines each one points. */
const NOTE = '# 2027\n\nText before.\n\n\n\n## Open\n\n- Ferry\n';
const SECTION = '## Rules (details)\n\n- Quiet\n- Few people';
const point = (at: number, proposed: string) => ({ section: '', from: at, to: at, proposed, insertAfter: false });
const [upper, lower] = [NOTE.indexOf('.\n') + 1, NOTE.indexOf('## Open')];

function twice(second: string, first = `\n\n${SECTION}`, text = `${SECTION}\n\n`) {
  const sidecar = MrsfSidecar.create('plan.md');
  writeChange(sidecar, NOTE, [point(upper, first)], { author: 'Assistant', why: 'They are missing.' });
  const written = writeChange(sidecar, NOTE, [point(lower, text)], { author: second, why: 'They are missing.' });
  return { written, open: sidecar.comments().filter((one) => !one.resolved) };
}

describe('the same text proposed twice', () => {
  it('takes the place of the own earlier proposal', () => {
    const { written, open } = twice('Assistant');
    expect(written.superseded).toHaveLength(1);
    expect(open.map(({ id }) => id)).toEqual([written.id]);
  });

  it('is refused where another author proposed it', () => {
    const { written, open } = twice('Editor');
    expect(written.heldBy).toHaveLength(1);
    expect(open).toHaveLength(1);
  });

  it('another text at the same place waits beside the first', () => {
    expect(twice('Assistant', undefined, 'Another line.\n\n').open).toHaveLength(2);
  });
});
