import { describe, expect, it, vi } from 'vitest';
import type { VersionPart, VersionReceipt } from '../../shared/own-versions';
import type { PluginManifest } from '../../shared/plugin-api';
import { findOffer, type Offer } from './offer';
import { plainSetup } from './setup';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, shell: {}, safeStorage: {}, BrowserWindow: { getAllWindows: () => [] } }));

const part = (id: string, version: string, sdk = '1.238'): VersionPart => ({
  id, version, sdk, kind: id === 'drey' ? 'program' : 'plugin', name: id === 'drey' ? 'Drey' : 'Crew', file: `${id}-${version}`, size: 1, sha256: '', commit: '', changes: '',
});
let minute = 0;
const receipt = (...parts: VersionPart[]): VersionReceipt => ({ format: 1, name: `${parts[0]!.id}-${parts[0]!.version}`, madeAt: new Date(Date.UTC(2026, 11, 25, 12, minute++)).toISOString(), title: '', ticket: null, checks: [], parts });
const manifest = (id: string, version: string, sdk = '1.200'): PluginManifest => ({ id, name: id === 'crew' ? 'Crew' : 'Maps', version, apiVersion: 1, requires: { sdk } }) as PluginManifest;

const offer = (receipts: VersionReceipt[], manifests = [manifest('crew', '1.1.0-rc.6')], isThere = (_: VersionPart): boolean => true): Promise<Offer> =>
  findOffer({ receipts, manifests, isThere: (one) => Promise.resolve(isThere(one)), running: plainSetup('0.10.0-rc.2', {}, new Date()), host: { sdk: { major: 1, minor: 238 }, drey: '0.10.0-rc.2' } });

const name = async (found: Promise<Offer>): Promise<string | null> => (await found).receipt?.name ?? null;

describe('the version that is offered', () => {
  it('is the newest one that is a step ahead, of Drey, of a plugin, or of both', async () => {
    expect(await name(offer([receipt(part('drey', '0.10.0-rc.3')), receipt(part('drey', '0.10.0-rc.4'))]))).toBe('drey-0.10.0-rc.4');
    expect(await name(offer([receipt(part('crew', '1.1.0-rc.7'))]))).toBe('crew-1.1.0-rc.7');
    expect(await name(offer([receipt(part('drey', '0.10.0-rc.2'), part('crew', '1.1.0-rc.7'))]))).toBe('drey-0.10.0-rc.2');
    expect(await name(offer([receipt(part('drey', '0.10.0-rc.2')), receipt(part('drey', '0.10.0-rc.1'))]))).toBeNull();
  });

  it('never takes a part back: an older one with it keeps the whole version away', async () => {
    expect(await name(offer([receipt(part('drey', '0.10.0-rc.3'), part('crew', '1.1.0-rc.5'))]))).toBeNull();
  });

  it('needs every file in the folder', async () => {
    const both = receipt(part('drey', '0.10.0-rc.3'), part('crew', '1.1.0-rc.7'));
    expect(await name(offer([both], undefined, ({ id }) => id === 'drey'))).toBeNull();
  });

  it('is an older one when the newest would stop a plugin, which is named', async () => {
    const crew = manifest('crew', '1.1.0-rc.6', '1.230');
    const made = [receipt(part('drey', '0.10.0-rc.3')), receipt(part('drey', '0.10.0-rc.4', '2.0'))];
    expect(await offer(made, [crew])).toMatchObject({ receipt: { name: 'drey-0.10.0-rc.3' }, heldBack: { label: 'Drey 0.10.0-rc.4', plugins: ['Crew'], needsDrey: false } });
  });

  it('is judged with the plugins that come with it, and one that needs a newer Drey is held back', async () => {
    expect(await name(offer([receipt(part('drey', '0.10.0-rc.3', '2.0'), part('crew', '1.1.0-rc.7', '2.0'))], [manifest('crew', '1.1.0-rc.6')]))).toBe('drey-0.10.0-rc.3');
    expect(await offer([receipt(part('crew', '1.1.0-rc.7', '1.300'))])).toEqual({ receipt: null, heldBack: { label: 'Crew 1.1.0-rc.7', plugins: ['Crew'], needsDrey: true } });
  });
});
