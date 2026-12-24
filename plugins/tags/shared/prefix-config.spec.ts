import { describe, expect, it } from 'vitest';
import { DEFAULT_TAG_ROLES } from '../../../shared/tag-roles';
import { normalizePrefixRows, renamedPrefixRows } from './prefix-config';

describe('normalizePrefixRows (req-595)', () => {
  it('keeps valid rows with their description, lower-cased', () => {
    expect(
      normalizePrefixRows([{ prefix: '#Proj/', color: '#4F9A90', description: ' Projects ' }], DEFAULT_TAG_ROLES),
    ).toEqual([{ prefix: 'proj', color: '#4f9a90', description: 'Projects' }]);
  });

  it('drops the rows that hold a role prefix — the role wins', () => {
    const rows = [
      { prefix: 'p', color: '#9a6a9e' },
      { prefix: 'm', color: '#c98a3c' },
      { prefix: 'p/acme', color: '#4f9a90' },
    ];
    expect(normalizePrefixRows(rows, DEFAULT_TAG_ROLES).map((r) => r.prefix)).toEqual(['p/acme']);
  });

  it('drops invalid and duplicate rows', () => {
    const rows = [
      { prefix: 'proj', color: '#ff0000' },
      { prefix: 'proj', color: '#00ff00' },
      { prefix: '', color: '#00ff00' },
      { prefix: 'x', color: 'red' },
      null,
    ];
    expect(normalizePrefixRows(rows, [])).toEqual([{ prefix: 'proj', color: '#ff0000' }]);
    expect(normalizePrefixRows('nope', [])).toEqual([]);
  });
});

describe('renamedPrefixRows', () => {
  const rows = [
    { prefix: 'cust', color: '#111111' },
    { prefix: 'cust/big', color: '#222222' },
    { prefix: 'custom', color: '#333333' },
  ];

  it('carries the colour of the tag and of those below it to the new name', () => {
    expect(renamedPrefixRows(rows, 'cust', 'client', false).map((r) => r.prefix)).toEqual(['client', 'client/big', 'custom']);
  });

  it('keeps the old row where tags still bear the old name, and a row of the new name wins', () => {
    expect(renamedPrefixRows(rows, 'cust', 'client', true)).toHaveLength(5);
    expect(renamedPrefixRows(rows, 'cust', 'custom', false)).toEqual([{ prefix: 'custom/big', color: '#222222' }, rows[2]]);
  });
});
