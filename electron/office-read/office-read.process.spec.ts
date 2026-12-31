import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OFFICE_MAX_BYTES, type OfficeReading, type OfficeWindow } from '../../shared/office-files';
import { officeZip, smallBook, smallWord } from '../../test-support/small-office';
import { FileProcess } from '../file-program/file-process';

const ALL: OfficeWindow = { chars: 100_000 };
const repoRoot = path.resolve(__dirname, '../..');
const OLD = Buffer.from('d0cf11e0a1b11ae1', 'hex');

let folder = '';
let office: FileProcess<OfficeWindow, OfficeReading>;

beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-office-')));
  const script = path.join(folder, 'office-program.js');
  const { bundleOfficeProgram } = await import('../../scripts/bundle-office-program.mjs');
  await bundleOfficeProgram(repoRoot, script);
  office = new FileProcess(script, OFFICE_MAX_BYTES);
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

const faultOf = async (file: Uint8Array): Promise<string> => {
  const reading = await office.read(file, ALL);
  return reading.kind === 'unreadable' ? reading.fault : reading.kind;
};

const paragraph = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('the program that reads Word and Excel files', () => {
  it('reads both, by what is in them', async () => {
    expect(await office.read(smallWord(paragraph('Äpfel &amp; Straßen')), ALL)).toMatchObject({ kind: 'word', text: 'Äpfel & Straßen' });
    expect(await office.read(smallBook([{ name: 'Costs', rows: '<row r="1"><c r="A1"><v>7</v></c></row>' }]), ALL)).toMatchObject({ kind: 'sheets', read: [{ rows: [{ row: 1, text: 'A: 7' }] }] });
  });

  it('says what is wrong with one that cannot be read', async () => {
    expect(await faultOf(Buffer.concat([OLD, Buffer.alloc(600)]))).toBe('old-format');
    expect(await faultOf(Buffer.concat([OLD, Buffer.alloc(600), Buffer.from('EncryptedPackage', 'utf16le')]))).toBe('password');
    expect(await faultOf(officeZip('xl/workbook.bin', { 'xl/workbook.bin': 'x' }))).toBe('old-format');
    expect(await faultOf(Buffer.from('no zip'))).toBe('damaged');
    expect(await faultOf(smallWord(paragraph('cut')).subarray(0, 300))).toBe('damaged');
    expect(await faultOf(officeZip('ppt/presentation.xml', { 'ppt/presentation.xml': '<p:presentation/>' }))).toBe('damaged');
  });

  it('opens none that unpacks beyond measure, in one part or in many', async () => {
    const spaces = Buffer.alloc(210 * 1024 * 1024, ' ');
    const bomb = officeZip('word/document.xml', { 'word/document.xml': spaces });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(await faultOf(bomb)).toBe('unpacks');
    const sheet = Buffer.concat([Buffer.from('<worksheet><sheetData/>'), spaces.subarray(0, 90 * 1024 * 1024), Buffer.from('</worksheet>')]);
    const names = ['a', 'b', 'c'];
    const relation = (name: string): string => `<Relationship Id="${name}" Type="x/worksheet" Target="${name}.xml"/>`;
    const many = officeZip('xl/w.xml', {
      'xl/w.xml': `<workbook><sheets>${names.map((name) => `<sheet name="${name}" r:id="${name}"/>`).join('')}</sheets></workbook>`,
      'xl/_rels/w.xml.rels': `<Relationships>${names.map(relation).join('')}</Relationships>`,
      ...Object.fromEntries(names.map((name) => [`xl/${name}.xml`, sheet])),
    });
    expect(await faultOf(many)).toBe('unpacks');
  });

  it('knows no entities of the file, and follows no name in it out of the zip', async () => {
    const entity = '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///C:/Windows/win.ini">]><w:document><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>';
    expect(await faultOf(officeZip('word/document.xml', { 'word/document.xml': entity }))).toBe('damaged');
    expect(await faultOf(officeZip('../../../../Windows/win.ini', {}))).toBe('damaged');
  });
});
