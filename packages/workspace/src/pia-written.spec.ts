import { describe, expect, it } from 'vitest';
import { parseWorkspace, writtenKeys } from './parse-workspace';
import { applyPiaChange, piaUnreadable, type PiaAccess } from './pia-access';
import { serializeWorkspace } from './serialize-workspace';

const FALLBACK = { id: 'w', name: 'W' };
const writtenPiaKey = (text: string): string | undefined => writtenKeys(text, ['pia'])?.['pia'];

/** The text written again from what was read of it, with `pia:` put back as written. */
function rewritten(text: string, eol: '\n' | '\r\n' = '\n'): string {
  const { definition } = parseWorkspace(text, FALLBACK);
  const written = writtenPiaKey(text);
  return serializeWorkspace({ ...definition, other: { ...definition.other, ...(written === undefined ? {} : { pia: written }) } }, eol);
}

const BLOCK = 'pia:\n  folders:\n    main/typo: privat';
const FLOW = 'pia: {folders: {main/typo: privat}}';

describe('`pia:` kept as written (req-814)', () => {
  it.each([
    ['a block as the last key', `---\nid: w\nname: W\n${BLOCK}\n---\n`, BLOCK],
    ['a block before another key', `---\nid: w\n${BLOCK}\nname: W\n---\n`, BLOCK],
    ['a flow map', `---\nid: w\nname: W\n${FLOW}\n---\n`, FLOW],
  ])('round-trips %s', (_name, text, key) => {
    expect(writtenPiaKey(text)).toBe(key);
    const out = rewritten(text);
    expect(writtenPiaKey(out)).toBe(key);
    expect(piaUnreadable(parseWorkspace(out, FALLBACK).problems)).toBe(true);
  });

  it('keeps the line ending of a CRLF file', () => {
    const out = rewritten(`---\r\nid: w\r\nname: W\r\n${BLOCK.replace(/\n/g, '\r\n')}\r\n---\r\n`, '\r\n');
    expect(out).toContain(BLOCK.replace(/\n/g, '\r\n'));
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('has nothing to keep without the key, without frontmatter, or in a frontmatter that is one flow map', () => {
    expect(writtenPiaKey('---\nid: w\n---\n')).toBeUndefined();
    expect(writtenPiaKey('pia: x')).toBeUndefined();
    expect(writtenPiaKey('---\n{id: w, pia: {default: maybe}}\n---\n')).toBeUndefined();
  });
});

describe('one change of the access lists', () => {
  const right: PiaAccess = { default: 'ask', sources: { main: 'open' }, folders: { 'main/Journal': 'none' } };

  it('sets and removes one rule and leaves the rest, whatever the case of the key', () => {
    expect(applyPiaChange(right, { op: 'set', list: 'folders', key: 'main/a', state: 'local' }).folders).toEqual({ 'main/Journal': 'none', 'main/a': 'local' });
    expect(applyPiaChange(right, { op: 'remove', list: 'folders', key: 'main/journal' })).toEqual({ default: 'ask', sources: { main: 'open' } });
  });

  it('changes nothing for a state that is none', () => {
    expect(applyPiaChange(right, { op: 'set', list: 'folders', key: 'main/journal', state: 'yes' as never })).toBe(right);
  });
});

describe('a frontmatter that is not fenced', () => {
  it.each(['id: w\npia:\n  default: none\n', '---\nid: w\npia:\n  default: none\n'])('reads as lists that cannot be read, never as none: %j', (text) => {
    expect(piaUnreadable(parseWorkspace(text, FALLBACK).problems)).toBe(true);
  });
});
