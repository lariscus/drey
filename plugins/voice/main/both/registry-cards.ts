/**
 * The graphics cards as Windows has noted them, read before anything is downloaded: the program that could ask the card
 * itself is part of the download. What cannot be read counts as unknown; then the measurement after it decides.
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import type { CardCheck } from '../../shared/voice-setup';

const CLASS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
const VALUES = ['DriverDesc', 'MatchingDeviceId', 'HardwareInformation.qwMemorySize'] as const;
const NVIDIA_OR_AMD = /ven_(?:10de|1002)\b/i;
/**
 * A chip of AMD beside the processor, which tells the memory of the computer it was given as its own. Cards of AMD can end
 * in *Graphics* too, such as the *RX 480*, but have another number.
 */
const CHIP = /^AMD Radeon(?:\(TM\))? (?:(?:RX )?Vega (?:\d|1[01]) |R\d |\d{3,4}[MS] )?Graphics$/i;
/** A card that is sold with 6 GB tells a little less. */
const ENOUGH = 6_000_000_000;
const ASK_MS = 10_000;

/** What `reg query <class> /s /v <value>` prints; null: it could not be asked. */
export type AskRegistry = (value: string) => Promise<string | null>;

const askRegistry: AskRegistry = (value) =>
  new Promise((resolve) => {
    const program = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'reg.exe');
    execFile(program, ['query', CLASS, '/s', '/v', value], { windowsHide: true, timeout: ASK_MS }, (_error, out) => resolve(out === '' ? null : out)); // 1 also when a key below may not be read
  });

/** The value of each key that has it. */
function valuesIn(text: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  let key = '';
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('HKEY_')) {
      key = line.trim();
    }
    const value = /^\s+\S+\s+REG_\w+\s+(.+?)\s*$/.exec(line)?.[1];
    if (value !== undefined) {
      found.set(key, value);
    }
  }
  return found;
}

/** A driver that writes it in another form has not told it. */
const bytesIn = (value = ''): number => (value.startsWith('0x') ? Number(value) : NaN);

export async function checkCards(ask: AskRegistry = askRegistry): Promise<CardCheck> {
  const texts = await Promise.all(VALUES.map(ask));
  const [names, makers, sizes] = texts.map((text) => (text === null ? null : valuesIn(text)));
  if (names == null || makers == null) {
    return { kind: 'unknown' };
  }
  const cards = [...makers].filter(([, maker]) => NVIDIA_OR_AMD.test(maker)).map(([key]) => ({ card: names.get(key) ?? '', memory: bytesIn(sizes?.get(key)) })).filter(({ card }) => !CHIP.test(card));
  if (cards.length === 0) {
    return { kind: 'none' };
  }
  if (cards.some(({ memory }) => memory >= ENOUGH)) {
    return { kind: 'fits' };
  }
  const largest = cards.reduce((one, other) => (other.memory > one.memory ? other : one));
  return cards.some(({ card, memory }) => card === '' || !(memory > 0)) ? { kind: 'unknown' } : { kind: 'small', ...largest };
}

