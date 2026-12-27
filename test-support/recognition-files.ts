/**
 * The two archives of the speech recognition as a spec wants them, small: the program packed here, the model as a
 * program for bzip2 packed it, since nothing in Drey can. The model's archive is longer than one block of bzip2.
 */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { RecognitionList } from '../plugins/voice/main/listening/recognition-list';
import type { ListedArchive, ListedEntry } from '../plugins/voice/main/voice-list';
import type { VoiceHosts } from './voice-hosts';

/** `model/encoder.int8.onnx`, `model/README.md` and `model/tokens.txt`. */
const MODEL = Buffer.from(
  'QlpoOTFBWSZTWRv7YmgE37tdgMiQQAH/4AAgb2eeQAgAQAG9wEBhgmBMBDRk0wMMEwJgIaMmmAmqkTUNDGk9QAAApVU9DJDQ0AGR6aanXewXfnueDLFjdlugBRYfSAKTTiqINJRBsqIMKiDkVEGcog' +
  '65RBoqINVRBzVEHcqINlRB6SqqinDL327ZsqIP7iqIOe6WPLFcNyog6EqINMlRBlKIMa8M5RBpy1zlEGuFRBvy35qiDPoyVEHVhUQfuFSVW1h0QBRaUAUWaAKLPzQBRc8EAUW1AFFigCi5/ZAKLZ07' +
  'dNEAUXcgCiy03oAotctcUAUWuzj/mKCskymsl3SUDQBnLn/////////////////////////////////////////////oAZ8ACgQoSqqaNGhoZGRiGmTTTBNMCaAyMJkZGTTEyNMAAmgAMCGjQyGRoZ' +
  'GmjRoYjAjEaAGmEZDQ0xNBoaMTRgjQyMRiTAATAAEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASYACYAAmAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACTAATAAEwAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAEVEjRRpMzSTEemjak009RtQDTQ9EehqMJoYmQBoNAMmRtHqJk0AADBDIGJoAMgAyBpoNBkAGJoDTQAAyBoGI2NLkLsSTYxhAkgAFqgKAIQmCIoh/0JtfSLwbIFfNoECcHI' +
  'wAFEMjCnJgVBPKBIVJLEtZZzZSS02wgKogrQLaW42Y2cqi3lWXAuJWFEuRtBczaS6G1FabWbYXUt5fcSKogrXVtaKIhcBRELEURCAoiFgCiISCiIXoURCaiIhXCiIXsURC+CiIWIoiGKFUQV3Qu5up' +
  'uxu5Xl4LybwbyWBei9l8MFkd7LIqCqaqAkbuKIhIKIhRITATiMPMEwBNVEQlFEQsICiIRnRFEQjGSQURCJWTFREJBREIEBREJKJRJBREKwlJZBREJhAURCzFEiKIhKQFEQokBREKJcjfDAmw34x2CL' +
  'qYMwhV8AYUwxHD8XwZKac1A3mpHAcRCcjCjmZB0EBSFFSEUdR2HceB5Hoex8H01RijlDFlQcm4nGGBMY4uWJKV0WkqogrSweNMggCgrjxVEFabHBYiqIK3aKqiCs0VRBWcYYlFUQVx5PL7SITsgTym' +
  'tVoMBOO0vM4UAESygAoiFAkjEoKqIK2cVRBWnqW0nLlsJ6qiCuSJuSKmyMpZsI2gVRBXb4lrq7iU5THMEcoUxzJzRzZzhzpzxz50B0J0R0Z0hEG/OAcEiSKOEcMiziHFOMRhGnHOQRxySPOUcskDmH' +
  'NJE5wq88zp0CSJMlDonSJUliXJgmSaOmdQmycJ06p1ieOudg7J2jtncO6d475PngKAoSiKM8J4ikKU8Z5DylMeY856CnPSVBUlUeoqz1nsPae4rD3nwPiVp8j5lcV5YH0LE+p9iyPuPvPwPxPyPzP0' +
  'P1NeYV2Blj9j9z+D+T+jYk9REQ67+yRP8f8vS+F3JFOFCQGR/syg',
  'base64',
);
const ENCODER = { entry: 'model/encoder.int8.onnx', name: 'encoder.onnx', bytes: 1334620, sha256: '0887ccb5279125294784e6f7db5b1acd5078225265f09250d037461ebb72c83d' };
const TOKENS = Buffer.from('<blk> 0\n');

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
const listed = (entry: string, name: string, data: Buffer): ListedEntry => ({ entry, name, bytes: data.length, sha256: sha256(data) });

/** A tar archive of plain files. */
export function tarOf(files: Readonly<Record<string, Buffer>>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, data]) => {
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write(data.length.toString(8).padStart(11, '0'), 124);
    head.write('0', 156);
    head.write('ustar', 257);
    return [head, data, Buffer.alloc((512 - (data.length % 512)) % 512)];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

export const PROGRAM = { 'package/sherpa-onnx.node': Buffer.from('the native part'), 'package/onnxruntime.dll': Buffer.from('what it needs') };

/** The list over small archives; the server has them. `program`: what the program's archive holds instead of the listed files. */
export function fakeRecognition(hosts: VoiceHosts, program: Readonly<Record<string, Buffer>> = PROGRAM): RecognitionList {
  const archive = (name: string, kind: ListedArchive['kind'], url: string, data: Buffer, packed: ListedArchive['packed'], entries: readonly ListedEntry[]): ListedArchive => {
    hosts.file(url, data);
    return { name, kind, url, bytes: data.length, sha256: sha256(data), packed, entries };
  };
  return {
    version: '1',
    hosts: ['registry.npmjs.org', 'github.com', 'release-assets.githubusercontent.com'],
    program: archive('program.tgz', 'program', 'https://registry.npmjs.org/program.tgz', gzipSync(tarOf(program)), 'gzip', Object.entries(PROGRAM).map(([entry, data]) => listed(entry, entry.slice('package/'.length), data))),
    model: archive('model.tar.bz2', 'model', 'https://github.com/model.tar.bz2', MODEL, 'bzip2', [ENCODER, listed('model/tokens.txt', 'tokens.txt', TOKENS)]),
  };
}
