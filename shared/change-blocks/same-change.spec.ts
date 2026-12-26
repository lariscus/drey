import { describe, expect, it } from 'vitest';
import { sameChange, standsAlready } from './same-change';

const SECTION = '## Vorgaben für die Planung (Details)\n\n- Ruhig\n- Wenig Menschen\n- Vegetarisch\n';
const NOTE = `# 2027\n\nText davor.\n\n${SECTION}\n## Offen\n\n- Fähre\n`;
const put = (at: number, insert: string) => [{ from: at, to: at, insert }];

describe('standsAlready', () => {
  const start = NOTE.indexOf('## Vorgaben');
  const end = start + SECTION.length;

  it('finds the section above and below the point, whatever blank lines lie between', () => {
    for (const at of [start, start - 1, end, end + 1]) {
      expect(standsAlready(NOTE, put(at, `${SECTION}\n`)), `at ${at}`).toBe(true);
    }
    expect(standsAlready(NOTE, put(start - 2, `\n\n${SECTION.trimEnd()}`))).toBe(true);
  });

  it('lets another text in, and the same text at another place', () => {
    expect(standsAlready(NOTE, put(end, SECTION.replace('Ruhig', 'Laut')))).toBe(false);
    expect(standsAlready(NOTE, put(NOTE.length, `\n${SECTION}`))).toBe(false);
    expect(standsAlready(NOTE, put(end, '\n---\n'))).toBe(false);
  });

  it('knows a sentence that stands there, but not a single word', () => {
    const note = 'Wir fahren im Juli. Es wird schön.';
    expect(standsAlready(note, put(19, ' Es wird schön.'))).toBe(true);
    expect(standsAlready('Es ist sehr schön.', put(12, 'sehr '))).toBe(false);
  });

  it('lets in a second row, a second line of code and a second item that read the same', () => {
    const again = (note: string, line: string): boolean => standsAlready(note, put(note.indexOf(line) + line.length, line));
    expect(again('| Was | Wie viel |\n| --- | --- |\n| Kaffee | zwei Euro |\n', '| Kaffee | zwei Euro |\n')).toBe(false);
    expect(again('```\nstep one more\n```\n', 'step one more\n')).toBe(false);
    expect(again('- noch ein Ei\n- Brot\n', '- noch ein Ei\n')).toBe(false);
    expect(standsAlready('```\ngo left go up\n```\n', put(11, ' go left'))).toBe(false);
    expect(again('Ein Absatz steht hier.\n\nEnde.\n', 'Ein Absatz steht hier.\n')).toBe(true);
  });

  it('a change that is made already', () => {
    expect(standsAlready(NOTE, [{ from: 0, to: 6, insert: '# 2027' }])).toBe(true);
    expect(standsAlready(NOTE, [{ from: 0, to: 6, insert: '# 2028' }])).toBe(false);
  });
});

describe('sameChange', () => {
  it('two insertions of one text with nothing but blank lines between', () => {
    const note = 'Oben.\n\n\nUnten.\n';
    expect(sameChange(note, put(6, `\n${SECTION}`), put(8, `${SECTION}\n`))).toBe(true);
    expect(sameChange(note, put(6, `\n${SECTION}`), put(note.length, `\n${SECTION}`))).toBe(false);
    expect(sameChange(note, put(6, `\n${SECTION}`), put(8, `${SECTION}- Mehr\n`))).toBe(false);
  });

  it('two changes that only move blank lines are the same only where they leave the same note', () => {
    const note = 'Eins.\n\n\nZwei.\n\n\nDrei.\n';
    const [upper, lower] = [note.indexOf('\nZwei'), note.indexOf('\nDrei')];
    const cut = (at: number) => [{ from: at, to: at + 1, insert: '' }];
    expect(sameChange(note, cut(upper), cut(lower))).toBe(false);
    expect(sameChange(note, cut(upper), cut(upper - 1))).toBe(true);
  });
});
