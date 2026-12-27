import { describe, expect, it } from 'vitest';
import { checkCards, type AskRegistry } from './registry-cards';

interface Key {
  readonly name?: string;
  readonly maker?: string;
  readonly memory?: string;
}
const CLASS = 'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
/** As `reg query /s /v` prints it, with the last line in the language of Windows. */
const registry = (...keys: Key[]): AskRegistry => (value) => {
  const of = { DriverDesc: 'name', MatchingDeviceId: 'maker' }[value] ?? 'memory';
  const lines = keys.flatMap((key, index) => (key[of as keyof Key] === undefined ? [] : ['', `${CLASS}\\000${index}`, `    ${value}    ${of === 'memory' ? 'REG_QWORD' : 'REG_SZ'}    ${key[of as keyof Key]}`]));
  return Promise.resolve([...lines, '', 'Suchvorgang abgeschlossen: 1 Zeichenfolge(n) gefunden.', ''].join('\r\n'));
};
const INTEL: Key = { name: 'Intel(R) UHD Graphics', maker: 'PCI\\VEN_8086&DEV_A788&SUBSYS_3CF417AA' };
const NVIDIA: Key = { name: 'NVIDIA GeForce RTX 3050', maker: 'pci\\ven_10de&dev_27e0&subsys_3cf417aa' };
const CHIP: Key = { name: 'AMD Radeon(TM) Graphics', maker: 'PCI\\VEN_1002&DEV_15BF' };
const REMOTE: Key = { name: 'Microsoft Remote Display Adapter', maker: 'RdpIdd_IndirectDisplay' };

describe('the graphics cards Windows knows', () => {
  it.each<[string, unknown, Key[]]>([
    ['one with enough memory beside a chip', { kind: 'fits' }, [INTEL, { ...NVIDIA, memory: '0x2ffa00000' }, REMOTE]],
    ['none of the two makers', { kind: 'none' }, [{ ...INTEL, memory: '0x400000000' }, REMOTE]],
    ['the largest of two small ones', { kind: 'small', card: 'NVIDIA GeForce RTX 3050', memory: 4 * 2 ** 30 }, [{ name: 'AMD Radeon', maker: 'PCI\\VEN_1002&DEV_1', memory: '0x20000000' }, { ...NVIDIA, memory: '0x100000000' }]],
    ['a chip of AMD that has memory of the computer', { kind: 'none' }, [{ ...CHIP, memory: '0x200000000' }]],
    ['the card beside such a chip', { kind: 'small', card: 'NVIDIA GeForce RTX 3050', memory: 4 * 2 ** 30 }, [{ ...CHIP, memory: '0x200000000' }, { ...NVIDIA, memory: '0x100000000' }]],
    ['a card that does not tell its memory', { kind: 'unknown' }, [INTEL, NVIDIA]],
    ['a memory in another form', { kind: 'unknown' }, [{ ...NVIDIA, memory: '0000000001000000' }]],
  ])('%s', async (_what, found, keys) => {
    expect(await checkCards(registry(...keys))).toEqual(found);
  });

  it.each<[string, string]>([
    ['AMD Radeon(TM) 780M Graphics', 'none'],
    ['AMD Radeon 890M Graphics', 'none'],
    ['AMD Radeon(TM) 8060S Graphics', 'none'],
    ['AMD Radeon(TM) Vega 8 Graphics', 'none'],
    ['AMD Radeon(TM) RX Vega 11 Graphics', 'none'],
    ['Radeon (TM) RX 480 Graphics', 'fits'],
    ['Radeon (TM) Pro WX 7100 Graphics', 'fits'],
    ['Radeon RX Vega 64', 'fits'],
    ['AMD Radeon RX 7900M', 'fits'],
  ])('%s: %s', async (name, kind) => {
    expect(await checkCards(registry({ ...CHIP, name, memory: '0x200000000' }))).toEqual({ kind });
  });

  it('are unknown where the registry cannot be asked', async () => {
    expect(await checkCards(() => Promise.resolve(null))).toEqual({ kind: 'unknown' });
  });
});
