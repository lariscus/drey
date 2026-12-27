import { describe, expect, it } from 'vitest';
import { canRecordChange, canRestore, contentHash, isDiagramChange, recordDiagramChange } from './diagram-change';
import { MrsfSidecar } from './mrsf-sidecar';
import { isReviewSidecar } from './sidecar-path';
import { applySuggestion } from './suggestions';
import { proposeTrackedChanges } from './tracked-changes';

// The board's concept (req-654, board 1); the store's rules are ADR-0124's.
const NOTE = [
  '# CSV export',
  '',
  '## Goal',
  '',
  'The owner exports the board as a CSV file.',
  '',
  '## Format',
  '',
  'Columns: id, title, stage. Separator: comma.',
  '',
  '## Not in scope',
  '',
  'Import.',
  '',
].join('\n');

const AFTER = NOTE.replace('a CSV file.', 'a CSV file, from the Work view and from the phone.')
  .replace('stage.', 'stage, persona.')
  .replace('comma.', 'semicolon, so Excel opens it in German locales.');

/** Applies every change at once, last first, as Accept all does. */
function applyAll(text: string, changes: ReturnType<typeof proposeTrackedChanges>): string {
  return [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce((acc, c) => applySuggestion(acc, c, { id: 'x', author: '', timestamp: '', text: '', resolved: false, x_drey_proposed: c.proposed, ...(c.insertAfter ? { x_drey_insert: 'after' as const } : {}) }), text);
}

describe('proposeTrackedChanges', () => {
  it('cuts one place per run of changed words — two in one line are two places', () => {
    const changes = proposeTrackedChanges(NOTE, AFTER);
    expect(changes.map((c) => [c.section, c.proposed, c.insertAfter])).toEqual([
      ['Goal', ', from the Work view and from the phone', true],
      ['Format', ', persona', true],
      ['Format', 'semicolon, so Excel opens it in German locales', false],
    ]);
    expect(NOTE.slice(changes[2].from, changes[2].to)).toBe('comma');
    expect(NOTE.slice(changes[1].from, changes[1].to)).toBe('stage');
  });

  it('accepting every change gives the proposed text', () => {
    expect(applyAll(NOTE, proposeTrackedChanges(NOTE, AFTER))).toBe(AFTER);
  });

  it('keeps runs that only spaces or punctuation separate as one place', () => {
    const after = NOTE.replace('exports the board', 'prints a list');
    const changes = proposeTrackedChanges(NOTE, after);
    expect(changes).toHaveLength(1);
    expect(NOTE.slice(changes[0].from, changes[0].to)).toBe('exports the board');
    expect(changes[0].proposed).toBe('prints a list');
  });

  it('a new line is inserted after the line before it', () => {
    const after = NOTE.replace('Import.\n', 'Import.\nExport to Excel files.\n');
    const changes = proposeTrackedChanges(NOTE, after);
    expect(changes).toHaveLength(1);
    expect(changes[0].insertAfter).toBe(true);
    expect(applyAll(NOTE, changes)).toBe(after);
  });

  it('a deletion is its own place', () => {
    const after = NOTE.replace(' Separator: comma.', '');
    const changes = proposeTrackedChanges(NOTE, after);
    expect(changes).toHaveLength(1);
    expect(changes[0].proposed).toBe('');
    expect(applyAll(NOTE, changes)).toBe(after);
  });

  it('nothing changed, nothing proposed', () => {
    expect(proposeTrackedChanges(NOTE, NOTE)).toEqual([]);
  });
});
describe('diagram change records', () => {
  const BEFORE = '<mxfile><diagram>a</diagram></mxfile>';
  const WRITTEN = '<mxfile><diagram>b</diagram></mxfile>';

  it('names the files Pia writes live', () => {
    expect(['flow.drawio', 'flow.drawio.svg', 'flow.drawio.png', 'seq.puml', 'seq.plantuml'].map(canRecordChange)).toEqual([true, true, true, true, true]);
    expect(['photo.png', 'note.md'].map(canRecordChange)).toEqual([false, false]);
    expect(isReviewSidecar('flow.drawio.review.yaml')).toBe(true);
  });

  it('keeps the version before her first unsettled write, one record per diagram', () => {
    const sidecar = MrsfSidecar.create('flow.drawio');
    const { id } = recordDiagramChange(sidecar, { author: 'Pia', previous: BEFORE, after: WRITTEN });
    const again = recordDiagramChange(sidecar, { author: 'Pia', previous: WRITTEN, after: '<mxfile>c</mxfile>' });
    expect(again.id).toBe(id);
    const record = sidecar.comments()[0];
    expect(isDiagramChange(record)).toBe(true);
    expect(record.x_drey_previous).toBe(BEFORE);
    expect(record.x_drey_written).toBe(contentHash('<mxfile>c</mxfile>'));
  });

  it('restores only while the file is unchanged since her write', () => {
    const sidecar = MrsfSidecar.create('flow.drawio');
    recordDiagramChange(sidecar, { author: 'Pia', previous: BEFORE, after: WRITTEN });
    const reread = MrsfSidecar.parse(sidecar.toString());
    const record = reread.ok ? reread.sidecar.comments()[0] : null;
    expect(record?.x_drey_previous).toBe(BEFORE);
    expect(canRestore(record!, WRITTEN.replace(/\n/g, '\r\n'))).toBe(true);
    expect(canRestore(record!, `${WRITTEN} edited`)).toBe(false);
  });
});