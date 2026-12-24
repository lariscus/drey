import { describe, expect, it } from 'vitest';
import { MrsfSidecar } from './mrsf-sidecar';
import type { MrsfComment } from './mrsf-types';

// The examples of MRSF v1.0 §11 (minimal, precise span, JSON form, threaded reply).
const MINIMAL = `mrsf_version: "1.0"
document: docs/architecture.md
comments:
  - id: 1d3c72b0
    author: Wictor (wictorwilen)
    timestamp: '2026-03-02T18:22:59.713284+00:00'
    text: "This section needs clarification."
    resolved: false
    line: 9
    selected_text: "The gateway component routes all inbound traffic."
    commit: 02eb613
`;

const SPAN = `mrsf_version: "1.0"
document: docs/architecture.md
comments:
  - id: 3eeccbd3
    author: Wictor (wictorwilen)
    timestamp: '2026-03-02T18:24:51.742976+00:00'
    text: "Is this phrasing correct?"
    type: question
    resolved: false
    commit: 02eb613
    line: 12
    end_line: 12
    start_column: 42
    end_column: 73
    selected_text: "While many concepts are represented"
`;

const SPAN_JSON = JSON.stringify({
  mrsf_version: '1.0',
  document: 'docs/architecture.md',
  comments: [
    {
      id: '3eeccbd3',
      author: 'Wictor (wictorwilen)',
      timestamp: '2026-03-02T18:24:51.742976+00:00',
      text: 'Is this phrasing correct?',
      type: 'question',
      resolved: false,
      commit: '02eb613',
      line: 12,
      end_line: 12,
      start_column: 42,
      end_column: 73,
      selected_text: 'While many concepts are represented',
    },
  ],
});

const THREAD = `mrsf_version: "1.0"
document: docs/architecture.md
comments:
  - id: 1d3c72b0
    author: Wictor (wictorwilen)
    timestamp: '2026-03-02T18:22:59.713284+00:00'
    text: "Initial comment."
    resolved: false
    line: 9
    commit: 02eb613
  - id: badf5462
    author: Wictor (wictorwilen)
    timestamp: '2026-03-02T19:44:24.558426+00:00'
    text: "Follow-up reply."
    resolved: false
    reply_to: 1d3c72b0
    commit: 02eb613
`;

function read(text: string): MrsfSidecar {
  const result = MrsfSidecar.parse(text);
  if (!result.ok) {
    throw new Error(`unreadable: ${result.reason}`);
  }
  return result.sidecar;
}

describe('MrsfSidecar.parse', () => {
  it('reads the minimal example', () => {
    const sidecar = read(MINIMAL);
    expect(sidecar.documentPath).toBe('docs/architecture.md');
    expect(sidecar.comments()).toEqual([
      {
        id: '1d3c72b0',
        author: 'Wictor (wictorwilen)',
        timestamp: '2026-03-02T18:22:59.713284+00:00',
        text: 'This section needs clarification.',
        resolved: false,
        line: 9,
        selected_text: 'The gateway component routes all inbound traffic.',
        commit: '02eb613',
      },
    ]);
  });

  it('reads the precise span the same from YAML and from JSON', () => {
    expect(read(SPAN_JSON).comments()).toEqual(read(SPAN).comments());
    expect(read(SPAN).comments()[0]).toMatchObject({ start_column: 42, end_column: 73, type: 'question' });
  });

  it('reads a threaded reply', () => {
    expect(read(THREAD).comments().map((c) => [c.id, c.reply_to])).toEqual([
      ['1d3c72b0', undefined],
      ['badf5462', '1d3c72b0'],
    ]);
  });

  it('accepts a newer minor version and refuses another major one', () => {
    expect(MrsfSidecar.parse(MINIMAL.replace('"1.0"', '"1.3"')).ok).toBe(true);
    expect(MrsfSidecar.parse(MINIMAL.replace('"1.0"', '"2.0"'))).toEqual({ ok: false, reason: 'version', version: '2.0' });
  });

  it('refuses what is not an MRSF document', () => {
    expect(MrsfSidecar.parse('just: [unclosed').ok).toBe(false);
    expect(MrsfSidecar.parse('document: a.md\ncomments: []\n')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(MrsfSidecar.parse('mrsf_version: "1.0"\ncomments: 3\n')).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('keeps an item without id or text in the file but does not show it', () => {
    const text = `${MINIMAL}  - author: someone\n    note: half written\n`;
    const sidecar = read(text);
    expect(sidecar.comments()).toHaveLength(1);
    expect(sidecar.toString()).toContain('half written');
  });
});

describe('MrsfSidecar writes', () => {
  const extras = `# reviewed in VS Code
mrsf_version: "1.0"
document: docs/architecture.md
x_tool_metadata:
  run: 7
comments:
  - id: 1d3c72b0
    author: Wictor (wictorwilen)
    timestamp: '2026-03-02T18:22:59.713284+00:00'
    text: "This section needs clarification."
    resolved: false
    x_ai_confidence: 0.82 # kept
    future_field: [a, b]
`;

  it('round-trips unknown fields, other tools x_ fields, YAML comments and quoting', () => {
    const sidecar = read(extras);
    sidecar.update('1d3c72b0', { resolved: true });
    const out = sidecar.toString();
    expect(out).toContain('# reviewed in VS Code');
    expect(out).toContain('x_tool_metadata:\n  run: 7');
    expect(out).toContain('x_ai_confidence: 0.82 # kept');
    expect(out).toContain('future_field: [ a, b ]');
    expect(out).toContain("timestamp: '2026-03-02T18:22:59.713284+00:00'");
    expect(out).toContain('resolved: true');
  });

  it('creates a sidecar and writes a new comment in MRSF field order', () => {
    const sidecar = MrsfSidecar.create('notes/plan.md');
    const comment: MrsfComment = {
      selected_text: 'space collects the nut',
      resolved: false,
      text: 'Space is Pause already.',
      timestamp: '2026-11-20T10:00:00.000Z',
      author: 'Robert',
      id: 'c1',
      line: 3,
    };
    sidecar.add(comment);
    expect(sidecar.toString()).toBe(
      [
        'mrsf_version: "1.0"',
        'document: notes/plan.md',
        'comments:',
        '  - id: c1',
        '    author: Robert',
        '    timestamp: 2026-11-20T10:00:00.000Z',
        '    text: Space is Pause already.',
        '    resolved: false',
        '    line: 3',
        '    selected_text: space collects the nut',
        '',
      ].join('\n'),
    );
    expect(read(sidecar.toString()).comments()).toEqual([comment]);
    expect(() => sidecar.add(comment)).toThrow(/exists/);
  });

  it('removes a field with null and keeps Drey suggestion fields', () => {
    const sidecar = read(MINIMAL);
    sidecar.update('1d3c72b0', {
      commit: null,
      type: 'suggestion',
      x_drey_proposed: '',
      x_drey_outcome: 'rejected',
      resolved: true,
    });
    const back = read(sidecar.toString()).comments()[0];
    expect(back.commit).toBeUndefined();
    expect(back).toMatchObject({ type: 'suggestion', x_drey_proposed: '', x_drey_outcome: 'rejected', resolved: true });
  });

  it("keeps a change's further places (x_drey_places, req-830): read back at once, a passage over the limit left out, null removes them", () => {
    const sidecar = read(MINIMAL);
    sidecar.update('1d3c72b0', {
      type: 'suggestion',
      x_drey_proposed: 'first',
      x_drey_places: [
        { selected_text: 'x'.repeat(5000), line: 3, end_line: 3, start_column: 0, end_column: 4, x_drey_proposed: 'second' },
        { selected_text: 'stage', line: 8, x_drey_proposed: ', persona', x_drey_insert: 'after' },
      ],
    });
    const places = [
      { line: 3, end_line: 3, start_column: 0, end_column: 4, x_drey_proposed: 'second' },
      { selected_text: 'stage', line: 8, x_drey_proposed: ', persona', x_drey_insert: 'after' },
    ];
    expect(sidecar.find('1d3c72b0')?.x_drey_places).toEqual(places);
    expect(read(sidecar.toString()).find('1d3c72b0')?.x_drey_places).toEqual(places);
    expect(sidecar.toString()).toContain('x_drey_places:');
    sidecar.update('1d3c72b0', { x_drey_places: null });
    expect(sidecar.find('1d3c72b0')?.x_drey_places).toBeUndefined();
    expect(sidecar.toString()).not.toContain('x_drey_places');
    const broken = read(
      ['mrsf_version: "1.0"', 'document: a.md', 'comments:', '  - id: c', '    text: why', '    type: suggestion', '    x_drey_proposed: first', '    x_drey_places:', '      - selected_text: q', ''].join('\n'),
    );
    expect(broken.find('c')?.x_drey_places).toBeUndefined();
  });

  it('promotes replies when their parent is deleted (MRSF §9.1)', () => {
    const sidecar = read(THREAD);
    sidecar.remove('1d3c72b0');
    expect(sidecar.comments()).toEqual([
      expect.objectContaining({ id: 'badf5462', line: 9 }),
    ]);
    expect(sidecar.toString()).not.toContain('reply_to');
  });

  it('re-parents a reply to its grandparent', () => {
    const sidecar = read(THREAD);
    sidecar.add({ id: 'c3', author: 'A', timestamp: 't', text: 'deeper', resolved: false, reply_to: 'badf5462' });
    sidecar.remove('badf5462');
    expect(sidecar.find('c3')?.reply_to).toBe('1d3c72b0');
  });

  it('cuts text at the spec limit and drops an over-long selected_text', () => {
    const sidecar = MrsfSidecar.create('a.md');
    sidecar.add({
      id: 'x',
      author: 'A',
      timestamp: 't',
      text: 'y'.repeat(20000),
      resolved: false,
      selected_text: 'z'.repeat(5000),
    });
    expect(sidecar.find('x')?.text).toHaveLength(16384);
    expect(sidecar.find('x')?.selected_text).toBeUndefined();
  });

  it('is empty once the last comment is removed', () => {
    const sidecar = read(MINIMAL);
    sidecar.remove('1d3c72b0');
    expect(sidecar.isEmpty).toBe(true);
  });
});
