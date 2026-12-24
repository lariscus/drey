import { describe, expect, it } from 'vitest';
import { runCheck } from './checks';
import { ownProse, plainWritingFindings, plainWritingVerdict } from './plain-writing';

/** req-973: the countable half of the plain-writing rule. */
const kinds = (text: string): string[] => plainWritingFindings(text).map((finding) => `${finding.kind}:${finding.text}`);

describe('plainWritingFindings (req-973)', () => {
  it('catches an em dash, a spaced en dash and a spaced hyphen used as a sentence break', () => {
    expect(kinds('The run failed — the repository is gone.')).toEqual(['dash:—']);
    expect(kinds('The run failed—the repository is gone.')).toEqual(['dash:—']);
    expect(kinds('Der Lauf ist fehlgeschlagen – das Repository fehlt.')).toEqual(['dash:–']);
    expect(kinds('The run failed - the repo is gone.')).toEqual(['dash:-']);
    expect(kinds('Two breaks — here — and – there.')).toEqual(['dash:—', 'dash:—', 'dash:–']);
  });

  it('lets a dash in code, in a fence, in a quotation and in a blockquote stand', () => {
    expect(kinds('Run `a — b` first.')).toEqual([]);
    expect(kinds('Before:\n```\nconst x = 1; // one — two\n```\nAfter.')).toEqual([]);
    expect(kinds('The note says "build it — now" in its title.')).toEqual([]);
    expect(kinds('Die Notiz sagt „erst bauen – dann prüfen“ dazu.')).toEqual([]);
    expect(kinds('He wrote:\n> keep it — all of it\nI agree.')).toEqual([]);
  });

  it('pairs German and French quotation marks by their opening side, and a stray inch mark blanks nothing', () => {
    expect(kinds('Er schrieb »ja« und dann — ohne Grund — »nein«.')).toEqual(['dash:—', 'dash:—']);
    expect(kinds('Il a dit «oui — peut-être» hier.')).toEqual([]);
    expect(kinds('A 12" monitor — then "the rest" stays.')).toEqual(['dash:—']);
  });

  it('lets a range, a table cell, a list bullet, an id and a hyphenated word stand', () => {
    expect(kinds('Plan 3–5 days, or 3 – 5 or 3 - 5 at most; the Müller-Lyer case and step-by-step stay.')).toEqual([]);
    expect(kinds('Open Mo – Fr, closed Sa.')).toEqual([]);
    expect(kinds('| Ticket | Owner |\n|---|---|\n| T-0058 | — |\n| T-0059 | - |')).toEqual([]);
    expect(kinds('- first point\n- second point\n  - nested point')).toEqual([]);
  });

  it('round 3: a single-quoted dash, a range of two single words or dates, and a hyphen between single letters pass', () => {
    expect(kinds("He wrote 'a — b' and left.")).toEqual([]);
    expect(kinds('Sie schrieb ‚ja‘ und ‘a — b’ dazu.')).toEqual([]);
    expect(kinds("The owner's note — and the crew's.")).toEqual(['dash:—']);
    expect(kinds('Geöffnet Januar – März, dann 1.3. – 5.3. und 2026-01-01 – 2026-02-01.')).toEqual([]);
    expect(kinds('Pick x - y or 3 - 4 as the axis.')).toEqual([]);
    expect(kinds('The run failed – the repo is gone. I - the owner - decide.')).toEqual(['dash:–', 'dash:-', 'dash:-']);
  });

  it('catches English and German filler where a paragraph opens or the text closes, as whole words', () => {
    expect(kinds('Great question. The card is up.')).toEqual(['filler:great question']);
    expect(kinds('The card is up.\n\nIn summary, it waits on you.')).toEqual(['filler:in summary']);
    expect(kinds('The card is up. I hope this helps, let me know if you need more.')).toEqual(['filler:hope this helps', 'filler:let me know if']);
    expect(kinds('Here’s a breakdown of the plan.')).toEqual(["filler:here's a breakdown"]);
    expect(kinds('Gute Frage! Die Karte steht.')).toEqual(['filler:gute frage']);
    expect(kinds('Zusammenfassend: drei Tickets sind offen. Ich hoffe, das hilft.')).toEqual(['filler:zusammenfassend', 'filler:ich hoffe, das hilft']);
  });

  it('passes the same words inside a sentence, inside a longer word or inside a quotation', () => {
    expect(kinds('Die Punkte stehen zusammengefasst im Ticket.')).toEqual([]);
    expect(kinds('Die zusammenfassende Notiz ist fertig.')).toEqual([]);
    expect(kinds('Das ist eine gute Fragestellung für morgen.')).toEqual([]);
    expect(kinds('It stays within summary limits.')).toEqual([]);
    expect(kinds('Let me know if the export should run nightly, then I set it up. The card is up.')).toEqual([]);
    expect(kinds('His note is titled "Great question" and stays.')).toEqual([]);
  });

  it('passes plain text and says what it found in one line', () => {
    expect(plainWritingFindings('T-0058 waits on your answer. The run can start after that.')).toEqual([]);
    expect(plainWritingVerdict('Done.')).toBeNull();
    expect(plainWritingVerdict('In summary — done — yes. Hope this helps.')).toBe('2 sentence dashes; filler "in summary", "hope this helps"');
    expect(ownProse('a `b` "c" d').replace(/\s+/g, ' ')).toBe('a d');
  });

  it('is the eval check plainWriting: the say and the text a proposal authored, not the text an edit keeps', () => {
    const reply = (say: string, proposal: { kind: string; [field: string]: unknown }) => ({ say, thought: null, proposals: [proposal], toolCalls: [] });
    const create = (description: string) => ({ kind: 'createTicket', title: 'Export', description });
    expect(runCheck({ kind: 'plainWriting' }, reply('The card is up.', create('Export as CSV.'))).pass).toBe(true);
    expect(runCheck({ kind: 'plainWriting' }, reply('The card is up — confirm it.', create('Export as CSV.'))).reason).toBe('1 sentence dash');
    expect(runCheck({ kind: 'plainWriting' }, reply('The card is up.', create('Export — as CSV.'))).pass).toBe(false);
    // An editTicket's description is the whole ticket text, the owner's old words kept: a reply cannot tell its own apart.
    expect(runCheck({ kind: 'plainWriting' }, reply('The card is up.', { kind: 'editTicket', id: 'T-0051', description: 'Old text — kept.' })).pass).toBe(true);
  });
});
