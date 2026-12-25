import { describe, expect, it } from 'vitest';
import { nextNumber, parseReceipt, type VersionPart, type VersionReceipt } from '.';

const DREY: VersionPart = { id: 'drey', kind: 'program', name: 'Drey', version: '0.10.0-rc.3', file: 'drey-0.10.0-rc.3-setup.exe', size: 5, sha256: 'a'.repeat(64), commit: 'b'.repeat(40), changes: '', sdk: '1.238', service: 'c'.repeat(16) };
const CREW: VersionPart = { id: 'crew', kind: 'plugin', name: 'Crew', version: '1.1.0-rc.7', file: 'crew-1.1.0-rc.7.zip', size: 5, sha256: 'd'.repeat(64), commit: 'e'.repeat(40), changes: 'Send back', sdk: '1.230', drey: '0.9.0' };
const receipt = (...parts: VersionPart[]): VersionReceipt => ({ format: 1, name: `${parts[0]!.id}-${parts[0]!.version}`, madeAt: '2026-12-25T13:12:00.000Z', title: '', ticket: null, parts, checks: [] });

describe('a receipt', () => {
  it('may be of Drey, of a plugin, or of both, Drey first', () => {
    for (const good of [receipt(DREY), receipt(CREW), receipt(DREY, CREW)]) {
      expect(parseReceipt(JSON.parse(JSON.stringify(good)))).toEqual(good);
    }
    expect(parseReceipt(receipt(CREW, DREY))).toBeNull();
    expect(parseReceipt(receipt(CREW, CREW))).toBeNull();
    expect(parseReceipt({ ...receipt(DREY), parts: [] })).toBeNull();
  });

  it('is refused when a field is none of the format, above all a file that is a path', () => {
    const wrong: object[] = [{ file: '../evil.exe' }, { file: 'a/b.exe' }, { file: 'C:\\evil.exe' }, { file: '.hidden' }, { sha256: 'A'.repeat(64) }, { version: '../1.0.0' }, { commit: 'abc' }, { kind: 'plugin' }, { size: 1.5 }, { sdk: '1' }, { service: 'x' }];
    for (const change of wrong) {
      expect(parseReceipt(receipt({ ...DREY, ...change } as VersionPart)), JSON.stringify(change)).toBeNull();
    }
    expect(parseReceipt({ ...receipt(DREY), format: 2 })).toBeNull();
    expect(parseReceipt({ ...receipt(DREY), name: 'drey-0.10.0-rc.4' })).toBeNull();
  });
});

describe('the next number', () => {
  it('counts on from the receipts of the same line, in whichever receipt the part stands', () => {
    const line = { version: '0.9.0', released: true };
    expect(nextNumber('drey', line, [])).toBe('0.10.0-rc.1');
    const made = [receipt(DREY, CREW), receipt({ ...DREY, version: '0.10.0-rc.12' }), receipt({ ...DREY, version: '0.11.0-rc.40' })];
    expect(nextNumber('drey', line, made)).toBe('0.10.0-rc.13');
    expect(nextNumber('crew', { version: '1.0.4', released: true }, made)).toBe('1.1.0-rc.8');
    expect(nextNumber('drey', { version: '0.10.0', released: false }, made)).toBe('0.10.0-rc.13');
  });
});
